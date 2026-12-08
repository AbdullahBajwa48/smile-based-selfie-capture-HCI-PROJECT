/**
 * Smile Capture — High-FPS YuNet Face & Landmark Worker
 *
 * Dedicated exclusively to fast YuNet face + 5-landmark detection (~20-35ms/frame)
 * so the live face rectangle tracks smoothly in real time without ever waiting
 * on MobileFaceNet expression inference.
 */

'use strict';

let cv = null;
let yunetDetector = null;
let ready = false;
let initializing = false;

let srcMat = null;
let grayMat = null;
let bgrMat = null;
let rotBgrMat = null;
let allocatedW = 0;
let allocatedH = 0;
let allocatedRotW = 0;
let allocatedRotH = 0;

let yunetInputW = 0;
let yunetInputH = 0;
let yunetScoreCached = null;

let activeRotationDeg = 0;
let noFaceTicks = 0;
let rotProbeCursor = 0;
const CANDIDATE_ROTATIONS = [0, 90, 270, 180];

function notifyInit(payload) {
  self.postMessage({ type: 'init-status', payload });
}

function waitForCvRuntime() {
  return new Promise((resolve, reject) => {
    const candidate = self.cv;
    if (!candidate) {
      reject(new Error('OpenCV global not found in tracker worker.'));
      return;
    }
    if (candidate instanceof Promise) {
      candidate.then((resolved) => {
        self.cv = resolved;
        if (resolved && typeof resolved.then === 'function' && !(resolved instanceof Promise)) {
          delete resolved.then;
        }
        resolve(resolved);
      }, reject);
      return;
    }
    if (typeof candidate.then === 'function') {
      delete candidate.then;
    }
    if (candidate.Mat && typeof candidate.FaceDetectorYN === 'function') {
      resolve(candidate);
      return;
    }
    const timer = setTimeout(() => reject(new Error('Tracker worker OpenCV init timed out.')), 25000);
    const prev = candidate.onRuntimeInitialized;
    candidate.onRuntimeInitialized = () => {
      clearTimeout(timer);
      if (typeof prev === 'function') prev();
      if (typeof candidate.then === 'function' && !(candidate instanceof Promise)) {
        delete candidate.then;
      }
      resolve(candidate);
    };
  });
}

async function fetchToVfs(virtualFile, url) {
  const resp = await fetch(url, { cache: 'no-cache' });
  if (!resp.ok) {
    throw new Error(`Missing model file: ${virtualFile} (HTTP ${resp.status})`);
  }
  const buf = await resp.arrayBuffer();
  if (!buf || buf.byteLength === 0) {
    throw new Error(`Empty model file: ${virtualFile}`);
  }
  try {
    cv.FS_unlink(`/${virtualFile}`);
  } catch {
    // Ignore
  }
  cv.FS_createDataFile('/', virtualFile, new Uint8Array(buf), true, false, false);
}

async function initializeTracker(spec = {}) {
  if (ready) {
    notifyInit({
      step: 'ready',
      message: 'AI smile detector ready.',
      opencvReady: true,
      faceReady: true,
      smileReady: true,
      aiReady: true,
      progress: 100,
    });
    return;
  }
  if (initializing) return;
  initializing = true;

  try {
    notifyInit({
      step: 'opencv-loading',
      message: 'OpenCV loading...',
      opencvReady: false,
      faceReady: false,
      smileReady: false,
      progress: 20,
    });

    if (!self.cv) {
      importScripts('models/opencv.js');
    }
    cv = await waitForCvRuntime();

    notifyInit({
      step: 'opencv-ready',
      message: 'OpenCV ready.',
      opencvReady: true,
      faceReady: false,
      smileReady: false,
      progress: 50,
    });

    notifyInit({
      step: 'classifiers-loading',
      message: 'Loading face tracker...',
      opencvReady: true,
      faceReady: false,
      smileReady: false,
      progress: 75,
    });

    await fetchToVfs('face_detection_yunet_2023mar.onnx', 'models/face_detection_yunet_2023mar.onnx');

    const scoreThresh = typeof spec.yunetScoreThreshold === 'number' ? spec.yunetScoreThreshold : 0.72;
    const nmsThresh = typeof spec.yunetNmsThreshold === 'number' ? spec.yunetNmsThreshold : 0.30;
    const topK = typeof spec.yunetTopK === 'number' ? spec.yunetTopK : 5000;

    yunetDetector = new cv.FaceDetectorYN(
      '/face_detection_yunet_2023mar.onnx',
      '',
      new cv.Size(256, 256),
      scoreThresh,
      nmsThresh,
      topK
    );

    ready = true;
    initializing = false;

    notifyInit({
      step: 'ready',
      message: 'AI smile detector ready.',
      opencvReady: true,
      faceReady: true,
      smileReady: true,
      aiReady: true,
      progress: 100,
    });
  } catch (err) {
    ready = false;
    initializing = false;
    notifyInit({
      step: 'failed',
      message: 'Initialization failed.',
      detail: err?.message || 'Tracker setup failed.',
      opencvReady: Boolean(cv),
      faceReady: false,
      smileReady: false,
      progress: 0,
    });
  }
}

function ensureFrameMats(w, h) {
  if (allocatedW === w && allocatedH === h && srcMat && grayMat && bgrMat) return;
  if (srcMat) srcMat.delete();
  if (grayMat) grayMat.delete();
  if (bgrMat) bgrMat.delete();
  srcMat = new cv.Mat(h, w, cv.CV_8UC4);
  grayMat = new cv.Mat(h, w, cv.CV_8UC1);
  bgrMat = new cv.Mat(h, w, cv.CV_8UC3);
  allocatedW = w;
  allocatedH = h;
}

function ensureRotBgr(w, h) {
  if (allocatedRotW === w && allocatedRotH === h && rotBgrMat) return;
  if (rotBgrMat) rotBgrMat.delete();
  rotBgrMat = new cv.Mat(h, w, cv.CV_8UC3);
  allocatedRotW = w;
  allocatedRotH = h;
}

function getRotatedDimensions(procW, procH, angleDeg) {
  if (angleDeg === 90 || angleDeg === 270) return { width: procH, height: procW };
  return { width: procW, height: procH };
}

function unrotateRect(rect, angleDeg, procW, procH) {
  if (!rect || angleDeg === 0) return rect;
  if (angleDeg === 90) {
    return { x: rect.y, y: procH - (rect.x + rect.width), width: rect.height, height: rect.width };
  }
  if (angleDeg === 270) {
    return { x: procW - (rect.y + rect.height), y: rect.x, width: rect.height, height: rect.width };
  }
  if (angleDeg === 180) {
    return { x: procW - (rect.x + rect.width), y: procH - (rect.y + rect.height), width: rect.width, height: rect.height };
  }
  return rect;
}

function unrotatePoint(pt, angleDeg, procW, procH) {
  if (!pt || angleDeg === 0) return pt;
  const [x, y] = pt;
  if (angleDeg === 90) return [y, procH - x];
  if (angleDeg === 270) return [procW - y, x];
  if (angleDeg === 180) return [procW - x, procH - y];
  return pt;
}

function evaluateLighting(meanBrightness, spec) {
  if (meanBrightness < spec.lowLightThreshold) return 'too_dark';
  if (meanBrightness > spec.highLightThreshold) return 'too_bright';
  return 'good';
}

function evaluateFacePosition(faceRect, procW, procH, spec) {
  if (!faceRect) return 'None';
  const minSz = Math.min(spec.minCenteredFaceSize || 40, Math.round(procW * 0.14));
  if (faceRect.width < minSz || faceRect.height < minSz) return 'Too small';
  const cx = faceRect.x + faceRect.width * 0.5;
  const cy = faceRect.y + faceRect.height * 0.5;
  const withinX = Math.abs(cx - procW * 0.5) <= procW * spec.faceCenterToleranceX;
  const withinY = Math.abs(cy - procH * 0.5) <= procH * spec.faceCenterToleranceY;
  return withinX && withinY ? 'Centered' : 'Off-center';
}

function detectYunetAtAngle(spec, angleDeg, procW, procH, facesMat) {
  const { width: rotW, height: rotH } = getRotatedDimensions(procW, procH, angleDeg);
  let targetBgr = bgrMat;
  if (angleDeg !== 0) {
    ensureRotBgr(rotW, rotH);
    const code =
      angleDeg === 90
        ? cv.ROTATE_90_CLOCKWISE
        : angleDeg === 270
          ? cv.ROTATE_90_COUNTERCLOCKWISE
          : cv.ROTATE_180;
    cv.rotate(bgrMat, rotBgrMat, code);
    targetBgr = rotBgrMat;
  }

  const scoreThresh = typeof spec.yunetScoreThreshold === 'number' ? spec.yunetScoreThreshold : 0.72;
  if (yunetScoreCached !== scoreThresh && typeof yunetDetector.setScoreThreshold === 'function') {
    yunetDetector.setScoreThreshold(scoreThresh);
    yunetScoreCached = scoreThresh;
  }

  if (yunetInputW !== rotW || yunetInputH !== rotH) {
    yunetDetector.setInputSize(new cv.Size(rotW, rotH));
    yunetInputW = rotW;
    yunetInputH = rotH;
  }

  yunetDetector.detect(targetBgr, facesMat);

  const rows = facesMat.rows || 0;
  if (rows === 0) return { angleDeg, rotW, rotH, faceRot: null, landmarksRot: null };

  let bestRow = 0;
  let maxArea = 0;
  for (let r = 0; r < rows; r += 1) {
    const area = facesMat.floatAt(r, 2) * facesMat.floatAt(r, 3);
    if (area > maxArea) {
      maxArea = area;
      bestRow = r;
    }
  }

  return {
    angleDeg,
    rotW,
    rotH,
    faceRot: {
      x: facesMat.floatAt(bestRow, 0),
      y: facesMat.floatAt(bestRow, 1),
      width: facesMat.floatAt(bestRow, 2),
      height: facesMat.floatAt(bestRow, 3),
    },
    landmarksRot: [
      [facesMat.floatAt(bestRow, 4), facesMat.floatAt(bestRow, 5)],
      [facesMat.floatAt(bestRow, 6), facesMat.floatAt(bestRow, 7)],
      [facesMat.floatAt(bestRow, 8), facesMat.floatAt(bestRow, 9)],
      [facesMat.floatAt(bestRow, 10), facesMat.floatAt(bestRow, 11)],
      [facesMat.floatAt(bestRow, 12), facesMat.floatAt(bestRow, 13)],
    ],
  };
}

function processTrackerFrame(msg) {
  if (!ready || !cv || !yunetDetector) return;

  const { buffer, width: procW, height: procH, videoW, videoH, spec } = msg;
  ensureFrameMats(procW, procH);
  srcMat.data.set(new Uint8ClampedArray(buffer));

  cv.cvtColor(srcMat, grayMat, cv.COLOR_RGBA2GRAY);
  const meanBrightness = cv.mean(grayMat)[0];
  const lightingStatus = evaluateLighting(meanBrightness, spec);
  cv.cvtColor(srcMat, bgrMat, cv.COLOR_RGBA2BGR);

  let facesMat = null;
  let bestFace = null;
  let mouthRoi = null;
  let landmarksProc = null;
  let isFaceWellPositioned = false;
  let facePositionStatus = 'None';
  let mouthWidthRatio = null;
  let mouthToEyeW = null;
  let noseToMouth = null;

  try {
    facesMat = new cv.Mat();
    let det = detectYunetAtAngle(spec, activeRotationDeg, procW, procH, facesMat);

    if (!det.faceRot) {
      noFaceTicks += 1;
      if (noFaceTicks % 10 === 0) {
        const remaining = CANDIDATE_ROTATIONS.filter((deg) => deg !== activeRotationDeg);
        const probeDeg = remaining[rotProbeCursor % remaining.length];
        rotProbeCursor += 1;
        const probe = detectYunetAtAngle(spec, probeDeg, procW, procH, facesMat);
        if (probe.faceRot) {
          det = probe;
          activeRotationDeg = probe.angleDeg;
          noFaceTicks = 0;
        }
      }
    } else {
      noFaceTicks = 0;
    }

    if (det.faceRot && det.landmarksRot) {
      bestFace = unrotateRect(det.faceRot, det.angleDeg, procW, procH);
      facePositionStatus = evaluateFacePosition(bestFace, procW, procH, spec);
      isFaceWellPositioned = facePositionStatus === 'Centered';

      const pts = det.landmarksRot;
      const eyeD = Math.max(1, Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]));
      const mouthR = pts[3];
      const mouthL = pts[4];
      const fw = Math.max(1, det.faceRot.width);
      const fh = Math.max(1, det.faceRot.height);
      const mouthW = Math.hypot(mouthR[0] - mouthL[0], mouthR[1] - mouthL[1]);
      mouthWidthRatio = mouthW / fw;
      mouthToEyeW = mouthW / eyeD;
      const mouthMidY = (mouthR[1] + mouthL[1]) * 0.5;
      noseToMouth = (mouthMidY - pts[2][1]) / eyeD;

      const padX = Math.max(5, Math.round(0.08 * fw));
      const padY = Math.max(4, Math.round(0.08 * fh));
      const mx0 = Math.min(mouthR[0], mouthL[0]);
      const mx1 = Math.max(mouthR[0], mouthL[0]);
      const my0 = Math.min(mouthR[1], mouthL[1]);
      const my1 = Math.max(mouthR[1], mouthL[1]);
      mouthRoi = unrotateRect(
        {
          x: Math.max(0, mx0 - padX),
          y: Math.max(0, my0 - Math.floor(padY * 0.5)),
          width: Math.max(10, mx1 - mx0 + padX * 2),
          height: Math.max(8, my1 - my0 + Math.round(padY * 1.5)),
        },
        det.angleDeg,
        procW,
        procH
      );

      landmarksProc = pts.map((pt) => unrotatePoint(pt, det.angleDeg, procW, procH));
    }
  } finally {
    if (facesMat && typeof facesMat.delete === 'function') facesMat.delete();
  }

  self.postMessage({
    type: 'frame-result',
    procW,
    procH,
    videoW,
    videoH,
    bestFace,
    mouthRoi,
    landmarksProc,
    mouthWidthRatio,
    mouthToEyeW,
    noseToMouth,
    isFaceWellPositioned,
    facePositionStatus,
    lightingStatus,
    meanBrightness,
    engine: 'worker-yunet',
  });
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data.type !== 'string') return;
  if (data.type === 'init') {
    initializeTracker(data.spec);
  } else if (data.type === 'frame') {
    try {
      processTrackerFrame(data);
    } catch (err) {
      self.postMessage({ type: 'frame-error', error: err?.message || 'Tracker frame error' });
    }
  }
});
