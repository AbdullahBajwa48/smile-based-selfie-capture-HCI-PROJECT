/**
 * Smile Capture — Dedicated MobileFaceNet Expression Web Worker
 *
 * Runs facial_expression_recognition_mobilefacenet_2022july.onnx on its own
 * background thread so YuNet face-box tracking stays 25-30+ FPS without pausing.
 */

'use strict';

let cv = null;
let ferNet = null;
let ready = false;
let initializing = false;

let srcMat = null;
let bgrMat = null;
let alignedMat = null;
let alignedGrayMat = null;
let allocW = 0;
let allocH = 0;
let happyEma = 0;
let bareTeethStreak = 0;

const EXPRESSIONS = ['angry', 'disgust', 'fearful', 'happy', 'neutral', 'sad', 'surprised'];
const HAPPY_ID = 3;
const SURPRISED_ID = 6;
const STD_POINTS = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

function waitForCvRuntime() {
  return new Promise((resolve, reject) => {
    const candidate = self.cv;
    if (!candidate) {
      reject(new Error('OpenCV global not found in FER worker.'));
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
    if (candidate.Mat && typeof candidate.readNetFromONNX === 'function') {
      resolve(candidate);
      return;
    }
    const timer = setTimeout(() => reject(new Error('FER worker OpenCV init timed out.')), 25000);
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
    throw new Error(`Missing FER model file: ${virtualFile} (HTTP ${resp.status})`);
  }
  const buf = await resp.arrayBuffer();
  if (!buf || buf.byteLength === 0) {
    throw new Error(`Empty FER model file: ${virtualFile}`);
  }
  try {
    cv.FS_unlink(`/${virtualFile}`);
  } catch {
    // Ignore if absent
  }
  cv.FS_createDataFile('/', virtualFile, new Uint8Array(buf), true, false, false);
}

async function initFerModel() {
  if (ready) {
    self.postMessage({ type: 'fer-init-status', ready: true });
    return;
  }
  if (initializing) return;
  initializing = true;

  try {
    if (!self.cv) {
      importScripts('models/opencv.js');
    }
    cv = await waitForCvRuntime();
    await fetchToVfs(
      'facial_expression_recognition_mobilefacenet_2022july.onnx',
      'models/facial_expression_recognition_mobilefacenet_2022july.onnx'
    );
    ferNet = cv.readNetFromONNX('/facial_expression_recognition_mobilefacenet_2022july.onnx');
    if (typeof ferNet.setPreferableBackend === 'function' && typeof cv.DNN_BACKEND_OPENCV === 'number') {
      ferNet.setPreferableBackend(cv.DNN_BACKEND_OPENCV);
    }
    if (typeof ferNet.setPreferableTarget === 'function' && typeof cv.DNN_TARGET_CPU === 'number') {
      ferNet.setPreferableTarget(cv.DNN_TARGET_CPU);
    }
    ready = true;
    initializing = false;
    self.postMessage({ type: 'fer-init-status', ready: true });
  } catch (err) {
    ready = false;
    initializing = false;
    self.postMessage({
      type: 'fer-init-status',
      ready: false,
      error: err?.message || 'FER worker setup failed',
    });
  }
}

function ensureMats(w, h) {
  if (!alignedMat) {
    alignedMat = new cv.Mat(112, 112, cv.CV_8UC3);
  }
  if (!alignedGrayMat) {
    alignedGrayMat = new cv.Mat(112, 112, cv.CV_8UC1);
  }
  if (allocW === w && allocH === h && srcMat && bgrMat) return;
  if (srcMat) srcMat.delete();
  if (bgrMat) bgrMat.delete();
  srcMat = new cv.Mat(h, w, cv.CV_8UC4);
  bgrMat = new cv.Mat(h, w, cv.CV_8UC3);
  allocW = w;
  allocH = h;
}

function softmax(logits) {
  const arr = Array.from(logits);
  if (arr.length === 0) return [];
  let maxVal = -Infinity;
  for (let i = 0; i < arr.length; i += 1) {
    if (arr[i] > maxVal) maxVal = arr[i];
  }
  let sum = 0;
  const exps = new Array(arr.length);
  for (let i = 0; i < arr.length; i += 1) {
    const v = Math.exp(arr[i] - maxVal);
    exps[i] = v;
    sum += v;
  }
  return sum <= 0 ? arr.map(() => 0) : exps.map((v) => v / sum);
}

function computeSimilarityTransform(srcPts, dstPts) {
  const n = srcPts.length;
  if (!n || n !== dstPts.length) return null;
  let sx = 0;
  let sy = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    sx += srcPts[i][0];
    sy += srcPts[i][1];
    dx += dstPts[i][0];
    dy += dstPts[i][1];
  }
  const msx = sx / n;
  const msy = sy / n;
  const mdx = dx / n;
  const mdy = dy / n;
  let varSrc = 0;
  let aSum = 0;
  let bSum = 0;
  for (let i = 0; i < n; i += 1) {
    const ux = srcPts[i][0] - msx;
    const uy = srcPts[i][1] - msy;
    const vx = dstPts[i][0] - mdx;
    const vy = dstPts[i][1] - mdy;
    varSrc += ux * ux + uy * uy;
    aSum += vx * ux + vy * uy;
    bSum += vy * ux - vx * uy;
  }
  if (varSrc < 1e-6) return null;
  const a = aSum / varSrc;
  const b = bSum / varSrc;
  return [a, -b, mdx - (a * msx - b * msy), b, a, mdy - (b * msx + a * msy)];
}

/**
 * Per-session NEUTRAL baseline of mouth geometry (scale-invariant, measured in
 * eye-distance units). Learned silently from frames the network is confident are
 * neutral, so "mouth wider / corners lifted compared with this person's resting
 * face" can separate a real smile from simply showing teeth.
 */
let neutralBase = null; // { w, n, count }
let wasGenuine = false;
let resetRunStartMs = 0;

function smileGeometry(mouthToEyeW, noseToMouth, spec) {
  if (!neutralBase || neutralBase.count < (spec.baselineMinSamples || 8) || typeof mouthToEyeW !== 'number' || typeof noseToMouth !== 'number') {
    return { known: false, ok: false, widthGain: null, lift: null };
  }
  const minGain = typeof spec.smileWidthGain === 'number' ? spec.smileWidthGain : 1.12;
  const minLift = typeof spec.smileCornerLift === 'number' ? spec.smileCornerLift : 0.10;
  const widthGain = mouthToEyeW / Math.max(1e-6, neutralBase.w);
  const lift = (neutralBase.n - noseToMouth) / Math.max(1e-6, Math.abs(neutralBase.n));
  return { known: true, ok: widthGain >= minGain || lift >= minLift, widthGain, lift };
}

function analyzeBareTeethWithoutSmile(alignedBgrMat, grayOutMat) {
  if (!cv || !alignedBgrMat || !grayOutMat) return false;
  cv.cvtColor(alignedBgrMat, grayOutMat, cv.COLOR_BGR2GRAY);
  const d = grayOutMat.data;
  const W = 112;
  const meanRect = (x0, y0, x1, y1) => {
    let s = 0;
    let n = 0;
    for (let y = y0; y <= y1; y += 1) {
      const rowOff = y * W;
      for (let x = x0; x <= x1; x += 1) {
        s += d[rowOff + x];
        n += 1;
      }
    }
    return n > 0 ? s / n : 128;
  };

  const skinMean = meanRect(48, 60, 64, 68);
  const upperLipMean = meanRect(46, 79, 66, 84);
  const brightThresh = skinMean * 1.12;
  const lipThresh = upperLipMean * 1.15;

  let brightTeethPx = 0;
  let brightRows = 0;
  let teethVsLip = 0;
  for (let y = 85; y <= 101; y += 1) {
    const rowOff = y * W;
    let rowHasBright = false;
    let hl = 0;
    for (let x = 45; x <= 67; x += 1) {
      const v = d[rowOff + x];
      if (v > brightThresh) {
        brightTeethPx += 1;
        rowHasBright = true;
      }
      if (x >= 48 && x <= 64 && v > lipThresh) hl += 1;
    }
    if (rowHasBright) brightRows += 1;
    if (y >= 86 && hl >= 4) teethVsLip += 1;
  }

  const upperMouthMean = meanRect(48, 90, 64, 92);
  const lowerLipMean = meanRect(48, 95, 64, 97);
  const bandW = lowerLipMean / Math.max(1, upperMouthMean);

  let lowBrightPx = 0;
  for (let y = 93; y <= 98; y += 1) {
    const rowOff = y * W;
    for (let x = 47; x <= 65; x += 1) {
      if (d[rowOff + x] > 118) lowBrightPx += 1;
    }
  }

  const chkMean = meanRect(26, 66, 38, 80);
  let chkVar = 0;
  let chkN = 0;
  for (let y = 66; y <= 80; y += 1) {
    const rowOff = y * W;
    for (let x = 26; x <= 38; x += 1) {
      const diff = d[rowOff + x] - chkMean;
      chkVar += diff * diff;
      chkN += 1;
    }
  }
  const chkStd = Math.sqrt(chkVar / Math.max(1, chkN));

  let rowMax = -Infinity;
  let rowMin = Infinity;
  for (let y = 86; y <= 97; y += 1) {
    const rm = meanRect(50, y, 62, y);
    if (rm > rowMax) rowMax = rm;
    if (rm < rowMin) rowMin = rm;
  }
  const openSeamRatio = (rowMax - rowMin) / Math.max(8, chkStd);

  const darkestY = (xStart, xEnd) => {
    let minSum = Infinity;
    let bestY = 92;
    for (let y = 85; y <= 101; y += 1) {
      const rowOff = y * W;
      let s = 0;
      for (let x = xStart; x <= xEnd; x += 1) s += d[rowOff + x];
      if (s < minSum) {
        minSum = s;
        bestY = y;
      }
    }
    return bestY;
  };

  const cornerLY = darkestY(40, 44);
  const cornerRY = darkestY(68, 72);
  const centerY = darkestY(53, 59);
  const cornerLift = centerY - (cornerLY + cornerRY) * 0.5;

  return (
    (brightRows >= 13 && brightTeethPx >= 155 && cornerLift < 5.0) ||
    (skinMean > 155 && teethVsLip >= 8 && openSeamRatio >= 3.45) ||
    (skinMean > 155 && bandW >= 1.15 && lowBrightPx >= 55)
  );
}

/**
 * Smile decision = MobileFaceNet "happy" evidence + anti-bare-teeth pixel check.
 * Rejects blank teeth-baring, open-mouth surprise, negative expressions,
 * and allows any genuine smile reaching >= minHappyProb (default 70%) to lock smoothly.
 */
function isGenuineSmile(probs, happyEmaVal, mouthWidthRatio, spec, mouthToEyeW = null, noseToMouth = null, bareTeeth = false) {
  const relax = wasGenuine ? (typeof spec.smileHysteresis === 'number' ? spec.smileHysteresis : 0.08) : 0;
  const minHappy = (typeof spec.minHappyProb === 'number' ? spec.minHappyProb : 0.70) - relax;
  const maxSurprised = typeof spec.maxSurprisedProb === 'number' ? spec.maxSurprisedProb : 0.30;
  const maxNegative = typeof spec.maxNegativeProb === 'number' ? spec.maxNegativeProb : 0.25;
  const minMouthWidth = typeof spec.mouthWidthMin === 'number' ? spec.mouthWidthMin : 0.28;

  const angryProb = probs[0] || 0;
  const disgustProb = probs[1] || 0;
  const fearfulProb = probs[2] || 0;
  const happyProb = probs[HAPPY_ID] || 0;
  const neutralProb = probs[4] || 0;
  const sadProb = probs[5] || 0;
  const surprisedProb = probs[SURPRISED_ID] || 0;
  const negativeProb = angryProb + disgustProb + fearfulProb + sadProb;

  let topIdx = 0;
  for (let i = 1; i < probs.length; i += 1) {
    if (probs[i] > probs[topIdx]) topIdx = i;
  }
  const topName = EXPRESSIONS[topIdx] || 'unknown';
  const geom = smileGeometry(mouthToEyeW, noseToMouth, spec);
  const out = (genuine, feedback, scoreOverride = null) => ({
    genuine,
    feedback,
    happyProb: scoreOverride !== null ? scoreOverride : happyProb,
    surprisedProb,
    topName,
    geom,
  });

  if (bareTeeth) return out(false, 'Smile naturally — don\'t just show teeth or open mouth', 0);
  if (mouthWidthRatio < minMouthWidth) return out(false, 'Smile wider — stretch mouth corners');
  if (surprisedProb >= maxSurprised || surprisedProb > happyProb * 0.5) return out(false, 'Mouth open — not a smile');
  if (negativeProb >= maxNegative || happyProb < negativeProb * 2 || angryProb + disgustProb >= 0.15) {
    return out(false, 'Relax & smile naturally');
  }

  const needHappy = minHappy;
  const needEma = Math.max(0.32, needHappy - 0.18);
  const happyIsTop = topIdx === HAPPY_ID;
  const gentleNeutralTop = topName === 'neutral' && happyProb >= needHappy && happyProb >= neutralProb * 0.8;
  if (!happyIsTop && !gentleNeutralTop) return out(false, 'Smile naturally to capture');

  if (happyProb < needHappy || happyEmaVal < needEma) {
    return out(false, topName === 'neutral' ? 'Face locked — smile naturally' : 'Smile a bit more');
  }
  return out(true, 'Smile confirmed — hold');
}

function classifyExpression(msg) {
  if (!ready || !cv || !ferNet) {
    self.postMessage({ type: 'fer-error', error: 'FER not ready' });
    return;
  }
  const { buffer, width: w, height: h, landmarks, mouthWidthRatio, mouthToEyeW, noseToMouth, epoch = 0, seq = 0, prevState = null, spec } = msg;
  resetRunStartMs = 0;
  neutralBase = msg.geomBase || null;
  if (prevState) {
    happyEma = typeof prevState.happyEma === 'number' ? prevState.happyEma : 0;
    bareTeethStreak = typeof prevState.bareTeethStreak === 'number' ? prevState.bareTeethStreak : 0;
    wasGenuine = Boolean(prevState.wasGenuine);
  }
  ensureMats(w, h);
  srcMat.data.set(new Uint8ClampedArray(buffer));
  cv.cvtColor(srcMat, bgrMat, cv.COLOR_RGBA2BGR);

  let affineMat = null;
  let blobMat = null;
  let outMat = null;

  try {
    const M = computeSimilarityTransform(landmarks, STD_POINTS);
    if (!M) {
      self.postMessage({
        type: 'fer-result',
        genuine: false,
        feedback: 'Face the camera',
        happyProb: 0,
        surprisedProb: 0,
        happyEma,
        mouthWidthRatio,
      });
      return;
    }

    affineMat = cv.matFromArray(2, 3, cv.CV_64FC1, M);
    cv.warpAffine(
      bgrMat,
      alignedMat,
      affineMat,
      new cv.Size(112, 112),
      cv.INTER_LINEAR,
      cv.BORDER_CONSTANT,
      new cv.Scalar()
    );
    blobMat = cv.blobFromImage(
      alignedMat,
      1.0 / 127.5,
      new cv.Size(112, 112),
      new cv.Scalar(127.5, 127.5, 127.5, 0),
      true,
      false
    );
    ferNet.setInput(blobMat, 'data');
    outMat = ferNet.forward();

    const probs = softmax(outMat.data32F);
    const bareTeeth = analyzeBareTeethWithoutSmile(alignedMat, alignedGrayMat);
    bareTeethStreak = bareTeeth ? bareTeethStreak + 1 : 0;
    const effectiveBareTeeth = bareTeeth && (!wasGenuine || bareTeethStreak >= 2);
    const alpha = typeof spec.emaAlpha === 'number' ? spec.emaAlpha : 0.55;
    const happyProb = effectiveBareTeeth ? 0 : (probs[HAPPY_ID] || 0);
    if (effectiveBareTeeth) {
      happyEma = 0;
    } else if (happyEma === 0) {
      happyEma = happyProb;
    } else {
      // Snap upward cleanly so the very first genuine smile frame reacts without a full-inference EMA lag
      const activeAlpha = happyProb > happyEma ? Math.max(alpha, 0.90) : alpha;
      happyEma = activeAlpha * happyProb + (1 - activeAlpha) * happyEma;
    }
    const decision = isGenuineSmile(probs, happyEma, mouthWidthRatio, spec, mouthToEyeW, noseToMouth, effectiveBareTeeth);
    wasGenuine = decision.genuine;
    if (spec.debugSmile) {
      console.debug('[smile]', decision.genuine, decision.topName, 'happy', happyProb.toFixed(2), 'ema', happyEma.toFixed(2),
        'surp', (probs[SURPRISED_ID] || 0).toFixed(2), 'geom', decision.geom && decision.geom.known
          ? `gain ${decision.geom.widthGain.toFixed(2)} lift ${decision.geom.lift.toFixed(2)}` : 'no-baseline');
    }

    self.postMessage({
      type: 'fer-result',
      epoch,
      seq,
      genuine: decision.genuine,
      feedback: decision.feedback,
      happyProb: decision.happyProb,
      surprisedProb: decision.surprisedProb,
      happyEma,
      bareTeethStreak,
      mouthWidthRatio,
    });
  } finally {
    if (affineMat && typeof affineMat.delete === 'function') affineMat.delete();
    if (blobMat && typeof blobMat.delete === 'function') blobMat.delete();
    if (outMat && typeof outMat.delete === 'function') outMat.delete();
  }
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data.type !== 'string') return;
  if (data.type === 'init') {
    initFerModel();
  } else if (data.type === 'reset') {
    happyEma = 0;
    bareTeethStreak = 0;
    wasGenuine = false;
  } else if (data.type === 'classify') {
    try {
      classifyExpression(data);
    } catch (err) {
      self.postMessage({ type: 'fer-error', error: err?.message || 'FER error' });
    }
  }
});
