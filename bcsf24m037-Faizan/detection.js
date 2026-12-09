/**
 * Smile Capture — Real-Time Face and Smile Detection
 *
 * Reads all detection thresholds lazily from window.SPEC_SHEET (defined at the
 * top of app.js) and processes raw frames from the hidden <video> source:
 *   1. Downscale frame to frameResize (480px width).
 *   2. Convert to grayscale and measure mean brightness (before equalizeHist).
 *   3. Apply equalizeHist for lighting normalization.
 *   4. Detect the primary face and verify frame centering + size tolerances.
 *   5. Crop the lower-half mouth ROI and detect smiles with haarcascade_smile.xml.
 *   6. Apply consecutive-frame temporal stability and render aligned rectangles
 *      onto the overlay <canvas> matching the mirrored preview canvas.
 */

(() => {
  'use strict';

  const DETECTION_STATES = {
    IDLE: 'IDLE',
    CAMERA_READY: 'CAMERA_READY',
    FACE_DETECTED: 'FACE_DETECTED',
    SMILE_DETECTED: 'SMILE_DETECTED',
    SMILE_LOCKED: 'SMILE_LOCKED',
  };

  /**
   * Lazily reads Spec Sheet constants from window.SPEC_SHEET so script load order
   * never breaks and all thresholds remain centralized at the top of app.js.
   */
  function getSpec() {
    if (!window.SPEC_SHEET) {
      throw new Error('window.SPEC_SHEET is not defined. Ensure app.js defines SPEC_SHEET.');
    }
    return window.SPEC_SHEET;
  }

  /* ------------------------------------------------------------------------
     1. INTERNAL STATE & PERSISTENT BUFFER REUSE
     ------------------------------------------------------------------------ */
  let videoEl = null;
  let previewEl = null;
  let overlayCanvasEl = null;
  let overlayCtx = null;

  const processCanvas = document.createElement('canvas');
  const processCtx = processCanvas.getContext('2d', { willReadFrequently: true });

  // Persistent offscreen canvas for canonical full-res mouth ROI resampling
  const roiCanvas = document.createElement('canvas');
  const roiCtx = roiCanvas.getContext('2d', { willReadFrequently: true });

  // Reusable OpenCV Mats to minimize per-frame allocation churn
  let srcMat = null;
  let grayMat = null;
  let eqMat = null;
  let allocatedWidth = 0;
  let allocatedHeight = 0;

  // Reusable rotated grayscale Mats for orientation-tolerant face detection
  let rotGrayMat = null;
  let rotEqMat = null;
  let allocatedRotW = 0;
  let allocatedRotH = 0;

  let canonSrcMat = null;
  let canonGrayMat = null;
  let canonEqMat = null;
  let allocatedCanonW = 0;
  let allocatedCanonH = 0;

  // Persistent BGR / aligned Mats for YuNet + MobileFaceNet inference
  let bgrMat = null;
  let rotBgrMat = null;
  let allocatedRotBgrW = 0;
  let allocatedRotBgrH = 0;
  let alignedMat = null;
  let alignedGrayMat = null;
  let yunetInputW = 0;
  let yunetInputH = 0;
  let yunetScoreCached = null;

  let isRunning = false;
  let loopTimerId = null;
  let loopToken = 0;
  let workerBusy = false;
  let workerBusySinceMs = 0;
  let attachedWorker = null;
  const attachedFerPool = new Map(); // worker -> { busy: boolean, busySinceMs: number }
  let ferDispatchSeq = 0;
  let ferLastCompletedSeq = 0;
  let lastFerDispatchMs = 0;
  let ferEpoch = 0;
  let ferDecision = {
    genuine: false,
    genuineStreak: 0,
    bareTeethStreak: 0,
    feedback: null,
    happyProb: null,
    surprisedProb: null,
    happyEma: 0,
    updatedAt: 0,
    epoch: 0,
  };
  let lastProcData = null;
  let lastProcW = 0;
  let lastProcH = 0;
  let workerNoFaceCounter = 0;
  // Neutral mouth-geometry baseline tracked on EVERY tracker frame (lower envelope:
  // drops fast to the narrowest/lowest mouth seen, rises very slowly).
  let geomBase = null; // { w, n, count }
  let geomSmooth = null; // { w, n }
  let geomLostSinceMs = 0;

  let overlayRafId = null;
  let overlayTarget = null;
  let smoothedFace = null;
  let smoothedSmile = null;
  let smoothedProgress = 0;

  let smileFrameCount = 0;
  let smileHoldElapsedMs = 0;
  let smileHoldStartMs = 0;
  let lastPositiveSmileMs = 0;
  let happyEma = 0;
  let bareTeethStreak = 0;
  let mainWasGenuine = false;
  let consecutiveFaceMisses = 0;
  let consecutiveSmileMisses = 0;
  let noSmileWithFaceTicks = 0;
  let altProbeIndex = 0;
  let activeRotationDeg = 0;
  let lastTickTimeMs = 0;
  let cooldownUntilMs = 0;
  let isSmileLocked = false;
  let currentDetectionState = DETECTION_STATES.IDLE;
  let isMirroredPreview = true;
  let onStateChangeCallback = null;
  let overlayHasContent = false;

  /* ------------------------------------------------------------------------
     2. OPENCV MEMORY MANAGEMENT
     ------------------------------------------------------------------------ */

  function releaseCanonMats() {
    if (canonSrcMat) {
      canonSrcMat.delete();
      canonSrcMat = null;
    }
    if (canonGrayMat) {
      canonGrayMat.delete();
      canonGrayMat = null;
    }
    if (canonEqMat) {
      canonEqMat.delete();
      canonEqMat = null;
    }
    allocatedCanonW = 0;
    allocatedCanonH = 0;
  }

  function releaseAiMats() {
    if (bgrMat) {
      bgrMat.delete();
      bgrMat = null;
    }
    if (rotBgrMat) {
      rotBgrMat.delete();
      rotBgrMat = null;
    }
    if (alignedMat) {
      alignedMat.delete();
      alignedMat = null;
    }
    if (alignedGrayMat) {
      alignedGrayMat.delete();
      alignedGrayMat = null;
    }
    allocatedRotBgrW = 0;
    allocatedRotBgrH = 0;
    yunetInputW = 0;
    yunetInputH = 0;
    yunetScoreCached = null;
  }

  function releaseRotMats() {
    if (rotGrayMat) {
      rotGrayMat.delete();
      rotGrayMat = null;
    }
    if (rotEqMat) {
      rotEqMat.delete();
      rotEqMat = null;
    }
    if (rotBgrMat) {
      rotBgrMat.delete();
      rotBgrMat = null;
    }
    allocatedRotW = 0;
    allocatedRotH = 0;
    allocatedRotBgrW = 0;
    allocatedRotBgrH = 0;
  }

  function releaseReusableMats() {
    if (srcMat) {
      srcMat.delete();
      srcMat = null;
    }
    if (grayMat) {
      grayMat.delete();
      grayMat = null;
    }
    if (eqMat) {
      eqMat.delete();
      eqMat = null;
    }
    allocatedWidth = 0;
    allocatedHeight = 0;
    releaseRotMats();
    releaseCanonMats();
    releaseAiMats();
  }

  function ensureMats(cv, width, height) {
    if (allocatedWidth === width && allocatedHeight === height && srcMat && grayMat && eqMat) {
      return;
    }
    releaseReusableMats();
    srcMat = new cv.Mat(height, width, cv.CV_8UC4);
    grayMat = new cv.Mat(height, width, cv.CV_8UC1);
    eqMat = new cv.Mat(height, width, cv.CV_8UC1);
    allocatedWidth = width;
    allocatedHeight = height;
  }

  function ensureRotMats(cv, width, height) {
    if (allocatedRotW === width && allocatedRotH === height && rotGrayMat && rotEqMat) {
      return;
    }
    releaseRotMats();
    rotGrayMat = new cv.Mat(height, width, cv.CV_8UC1);
    rotEqMat = new cv.Mat(height, width, cv.CV_8UC1);
    allocatedRotW = width;
    allocatedRotH = height;
  }

  function ensureCanonMats(cv, width, height) {
    if (
      allocatedCanonW === width &&
      allocatedCanonH === height &&
      canonSrcMat &&
      canonGrayMat &&
      canonEqMat
    ) {
      return;
    }
    releaseCanonMats();
    canonSrcMat = new cv.Mat(height, width, cv.CV_8UC4);
    canonGrayMat = new cv.Mat(height, width, cv.CV_8UC1);
    canonEqMat = new cv.Mat(height, width, cv.CV_8UC1);
    allocatedCanonW = width;
    allocatedCanonH = height;
  }

  function ensureAiMats(cv, width, height) {
    if (!bgrMat || bgrMat.rows !== height || bgrMat.cols !== width) {
      if (bgrMat) bgrMat.delete();
      bgrMat = new cv.Mat(height, width, cv.CV_8UC3);
    }
    if (!alignedMat) {
      alignedMat = new cv.Mat(112, 112, cv.CV_8UC3);
    }
    if (!alignedGrayMat) {
      alignedGrayMat = new cv.Mat(112, 112, cv.CV_8UC1);
    }
  }

  function ensureRotBgrMat(cv, width, height) {
    if (allocatedRotBgrW === width && allocatedRotBgrH === height && rotBgrMat) {
      return;
    }
    if (rotBgrMat) {
      rotBgrMat.delete();
      rotBgrMat = null;
    }
    rotBgrMat = new cv.Mat(height, width, cv.CV_8UC3);
    allocatedRotBgrW = width;
    allocatedRotBgrH = height;
  }

  /* ------------------------------------------------------------------------
     3. OVERLAY VISUALIZATION (Mirrored & Responsive object-fit: cover math)
     ------------------------------------------------------------------------ */

  function clearOverlay() {
    overlayTarget = null;
    smoothedFace = null;
    smoothedSmile = null;
    smoothedProgress = 0;
    if (!overlayCanvasEl || !overlayCtx || !overlayHasContent) return;
    overlayCtx.clearRect(0, 0, overlayCanvasEl.width, overlayCanvasEl.height);
    overlayHasContent = false;
  }

  function lerpRect(prev, next, alpha) {
    if (!next) return null;
    if (!prev) return { ...next };
    if (Math.abs(prev.x - next.x) > next.width * 0.65 || Math.abs(prev.y - next.y) > next.height * 0.65) {
      return { ...next };
    }
    return {
      x: prev.x + (next.x - prev.x) * alpha,
      y: prev.y + (next.y - prev.y) * alpha,
      width: prev.width + (next.width - prev.width) * alpha,
      height: prev.height + (next.height - prev.height) * alpha,
    };
  }

  function traceRoundedRectFromTop(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
    const midX = x + w * 0.5;
    ctx.beginPath();
    ctx.moveTo(midX, y);
    ctx.lineTo(x + w - rad, y);
    ctx.arcTo(x + w, y, x + w, y + rad, rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
    ctx.lineTo(x + rad, y + h);
    ctx.arcTo(x, y + h, x, y + h - rad, rad);
    ctx.lineTo(x, y + rad);
    ctx.arcTo(x, y, x + rad, y, rad);
    ctx.closePath();
  }

  function getRoundedRectPerimeter(w, h, r) {
    const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
    return Math.max(1, 2 * (w + h) - (8 - 2 * Math.PI) * rad);
  }

  /**
   * Maps a rectangle from resized processing coordinates into displayed container
   * coordinates, matching the cover scaling and mirroring of #preview-canvas.
   */
  function mapRectToOverlay(rect, procW, procH, videoW, videoH, viewW, viewH, mirrored) {
    const videoAspect = videoW / videoH;
    const viewAspect = viewW / viewH;

    let renderW;
    let renderH;
    let offsetX;
    let offsetY;

    if (videoAspect > viewAspect) {
      renderH = viewH;
      renderW = viewH * videoAspect;
      offsetX = (viewW - renderW) / 2;
      offsetY = 0;
    } else {
      renderW = viewW;
      renderH = viewW / videoAspect;
      offsetX = 0;
      offsetY = (viewH - renderH) / 2;
    }

    const scaleX = renderW / procW;
    const scaleY = renderH / procH;

    let drawX = offsetX + rect.x * scaleX;
    const drawY = offsetY + rect.y * scaleY;
    const drawW = rect.width * scaleX;
    const drawH = rect.height * scaleY;

    if (mirrored) {
      drawX = viewW - (drawX + drawW);
    }

    return { x: drawX, y: drawY, width: drawW, height: drawH };
  }

  function drawLabeledBox(ctx, box, strokeColor, fillColor, label, progress = 0) {
    ctx.save();
    const radius = 10;
    const x = Math.round(box.x) + 0.5;
    const y = Math.round(box.y) + 0.5;
    const w = Math.max(0, Math.round(box.width));
    const h = Math.max(0, Math.round(box.height));

    const clampedProgress = Math.max(0, Math.min(1, progress || 0));
    const showProgress = clampedProgress > 0.01;

    ctx.lineWidth = showProgress ? 2 : 2.5;
    ctx.strokeStyle = showProgress && clampedProgress < 1 ? 'rgba(56, 189, 248, 0.35)' : strokeColor;
    ctx.fillStyle = fillColor;

    traceRoundedRectFromTop(ctx, x, y, w, h, radius);
    ctx.fill();
    ctx.stroke();

    // Fill the border of the face rectangle progressively in green while capturing
    if (showProgress && w > 8 && h > 8) {
      const perim = getRoundedRectPerimeter(w, h, radius);
      const fillLen = Math.min(perim, Math.max(4, clampedProgress * perim));
      traceRoundedRectFromTop(ctx, x, y, w, h, radius);
      ctx.lineWidth = clampedProgress >= 1 ? 3.5 : 3.2;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#22C55E';
      ctx.shadowColor = 'rgba(34, 197, 94, 0.72)';
      ctx.shadowBlur = 10;
      if (clampedProgress < 0.995 && typeof ctx.setLineDash === 'function') {
        ctx.setLineDash([fillLen, perim + 16]);
      }
      ctx.stroke();
      if (typeof ctx.setLineDash === 'function') {
        ctx.setLineDash([]);
      }
      ctx.shadowBlur = 0;
    }

    const activePillColor = showProgress ? '#22C55E' : strokeColor;

    ctx.font = '600 11px Inter, system-ui, sans-serif';
    const textWidth = ctx.measureText(label).width;
    const tagW = textWidth + 14;
    const tagH = 20;
    const tagX = Math.max(4, x);
    const tagY = y - tagH - 4 >= 4 ? y - tagH - 4 : y + 4;

    ctx.fillStyle = activePillColor;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(tagX, tagY, tagW, tagH, 999);
    } else {
      ctx.rect(tagX, tagY, tagW, tagH);
    }
    ctx.fill();

    ctx.fillStyle = '#071410';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, tagX + 7, tagY + tagH / 2 + 0.5);
    ctx.restore();
  }

  function getTargetCaptureProgress() {
    const spec = getSpec();
    if (isSmileLocked) return 1;
    if (spec.smileHoldMs && spec.smileHoldMs > 0) {
      return Math.max(0, Math.min(1, smileHoldElapsedMs / spec.smileHoldMs));
    }
    if (spec.consecutiveSmileFrames > 0) {
      return Math.max(0, Math.min(1, smileFrameCount / spec.consecutiveSmileFrames));
    }
    return 0;
  }

  function drawOverlayNow(faceRect, smileRect, isCentered, procW, procH, videoW, videoH, progressVal) {
    if (!overlayCanvasEl || !overlayCtx || !previewEl) return;

    if (!faceRect && !smileRect) {
      clearOverlay();
      return;
    }

    const viewW = previewEl.clientWidth;
    const viewH = previewEl.clientHeight;
    if (viewW <= 0 || viewH <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(viewW * dpr);
    const targetH = Math.round(viewH * dpr);

    if (overlayCanvasEl.width !== targetW || overlayCanvasEl.height !== targetH) {
      overlayCanvasEl.width = targetW;
      overlayCanvasEl.height = targetH;
    }

    overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    overlayCtx.clearRect(0, 0, viewW, viewH);
    overlayHasContent = true;

    const p = Math.max(0, Math.min(1, progressVal || 0));

    if (faceRect) {
      const faceBox = mapRectToOverlay(
        faceRect,
        procW,
        procH,
        videoW,
        videoH,
        viewW,
        viewH,
        isMirroredPreview
      );

      let faceColor = '#F59E0B';
      let faceFill = 'rgba(245, 158, 11, 0.08)';
      let faceLabel = 'Center face';

      if (isCentered) {
        if (isSmileLocked || p >= 0.995) {
          faceColor = '#22C55E';
          faceFill = 'rgba(34, 197, 94, 0.12)';
          faceLabel = 'Capturing!';
        } else if (p > 0.01) {
          faceColor = '#22C55E';
          faceFill = 'rgba(34, 197, 94, 0.08)';
          faceLabel = `Capturing ${Math.round(p * 100)}%`;
        } else {
          faceColor = '#38BDF8';
          faceFill = 'rgba(56, 189, 248, 0.05)';
          faceLabel = 'Face';
        }
      }

      drawLabeledBox(overlayCtx, faceBox, faceColor, faceFill, faceLabel, isCentered ? p : 0);
    }

    if (smileRect) {
      const smileBox = mapRectToOverlay(
        smileRect,
        procW,
        procH,
        videoW,
        videoH,
        viewW,
        viewH,
        isMirroredPreview
      );

      const smileColor = isSmileLocked ? '#22C55E' : '#FBBF24';
      const smileFill = isSmileLocked
        ? 'rgba(34, 197, 94, 0.18)'
        : 'rgba(251, 191, 36, 0.16)';
      drawLabeledBox(
        overlayCtx,
        smileBox,
        smileColor,
        smileFill,
        isSmileLocked ? 'Smile Locked' : 'Smile',
        0
      );
    }
  }

  function renderDetections(faceRect, smileRect, isCentered, procW, procH, videoW, videoH) {
    if (!faceRect && !smileRect) {
      clearOverlay();
      return;
    }

    const targetProgress = getTargetCaptureProgress();
    overlayTarget = {
      faceRect,
      smileRect,
      isCentered,
      procW,
      procH,
      videoW,
      videoH,
      targetProgress,
    };

    // Draw immediately when RAF loop isn't active (e.g., synchronous unit tests)
    if (!isRunning || overlayRafId === null) {
      drawOverlayNow(faceRect, smileRect, isCentered, procW, procH, videoW, videoH, targetProgress);
    }
  }

  function startOverlayAnimLoop() {
    if (overlayRafId !== null || typeof window.requestAnimationFrame !== 'function') return;
    const step = () => {
      if (!isRunning) {
        overlayRafId = null;
        return;
      }
      if (overlayTarget && overlayTarget.faceRect) {
        smoothedFace = lerpRect(smoothedFace, overlayTarget.faceRect, 0.45);
        smoothedSmile = overlayTarget.smileRect
          ? lerpRect(smoothedSmile, overlayTarget.smileRect, 0.45)
          : null;
        smoothedProgress =
          smoothedProgress + (overlayTarget.targetProgress - smoothedProgress) * 0.28;
        if (overlayTarget.targetProgress === 0 && smoothedProgress < 0.01) {
          smoothedProgress = 0;
        }
        drawOverlayNow(
          smoothedFace,
          smoothedSmile,
          overlayTarget.isCentered,
          overlayTarget.procW,
          overlayTarget.procH,
          overlayTarget.videoW,
          overlayTarget.videoH,
          smoothedProgress
        );
      }
      overlayRafId = window.requestAnimationFrame(step);
    };
    overlayRafId = window.requestAnimationFrame(step);
  }

  function stopOverlayAnimLoop() {
    if (overlayRafId !== null && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(overlayRafId);
    }
    overlayRafId = null;
  }

  /* ------------------------------------------------------------------------
     4. CENTERING, LIGHTING & TEMPORAL STABILITY
     ------------------------------------------------------------------------ */

  function evaluateLighting(meanBrightness, spec) {
    if (meanBrightness < spec.lowLightThreshold) return 'too_dark';
    if (meanBrightness > spec.highLightThreshold) return 'too_bright';
    return 'good';
  }

  function evaluateFacePosition(faceRect, procW, procH, spec) {
    if (!faceRect) return 'None';
    const meetsMinSize =
      faceRect.width >= spec.minCenteredFaceSize &&
      faceRect.height >= spec.minCenteredFaceSize;
    if (!meetsMinSize) return 'Too small';

    const faceCenterX = faceRect.x + faceRect.width * 0.5;
    const faceCenterY = faceRect.y + faceRect.height * 0.5;
    const withinX = Math.abs(faceCenterX - procW * 0.5) <= procW * spec.faceCenterToleranceX;
    const withinY = Math.abs(faceCenterY - procH * 0.5) <= procH * spec.faceCenterToleranceY;
    return withinX && withinY ? 'Centered' : 'Off-center';
  }

  function isFaceWithinCenter(faceRect, procW, procH, spec) {
    return evaluateFacePosition(faceRect, procW, procH, spec) === 'Centered';
  }

  /**
   * Validates a raw Haar smile candidate against mouth proportions and position
   * inside the lower-half ROI so chin-edge, nostril-top, and tiny off-center
   * skin noise detections do not pass as confirmed smiles.
   */
  function isValidSmileCandidate(candidate, roiW, roiH, faceRect, spec) {
    if (!candidate || !faceRect || roiW <= 0 || roiH <= 0) return false;
    const minPropWidth = Math.max(spec.smile.minSize, Math.round(faceRect.width * 0.26));
    const aspectRatio = candidate.width / Math.max(1, candidate.height);
    if (candidate.width < minPropWidth || aspectRatio < 1.65) {
      return false;
    }
    const cx = candidate.x + candidate.width * 0.5;
    const cy = candidate.y + candidate.height * 0.5;
    return (
      cx >= roiW * 0.20 &&
      cx <= roiW * 0.80 &&
      cy >= roiH * 0.14 &&
      cy <= roiH * 0.84
    );
  }

  function updateTemporalStability(hasCenteredFace, hasSmile, spec, elapsedDtMs) {
    const now = Date.now();
    if (now < cooldownUntilMs) {
      smileHoldElapsedMs = 0;
      smileHoldStartMs = 0;
      lastPositiveSmileMs = 0;
      smileFrameCount = 0;
      consecutiveFaceMisses = 0;
      consecutiveSmileMisses = 0;
      isSmileLocked = false;
      return hasCenteredFace ? DETECTION_STATES.FACE_DETECTED : DETECTION_STATES.CAMERA_READY;
    }

    const useHoldTimer = Boolean(spec.smileHoldMs && spec.smileHoldMs > 0);

    if (!hasCenteredFace) {
      consecutiveFaceMisses += 1;
      isSmileLocked = false;
      if (consecutiveFaceMisses >= 8) {
        smileHoldElapsedMs = 0;
        smileHoldStartMs = 0;
        lastPositiveSmileMs = 0;
        smileFrameCount = 0;
        consecutiveSmileMisses = 0;
      }
      return DETECTION_STATES.CAMERA_READY;
    }

    consecutiveFaceMisses = 0;

    if (!hasSmile) {
      isSmileLocked = false;
      consecutiveSmileMisses += 1;
      if (useHoldTimer) {
        const graceExpired =
          lastPositiveSmileMs === 0 ||
          (now - lastPositiveSmileMs > 900 && consecutiveSmileMisses >= (spec.smileMissResetCount || 5));
        if (graceExpired) {
          smileHoldStartMs = 0;
          lastPositiveSmileMs = 0;
          smileHoldElapsedMs = 0;
        }
        smileFrameCount = Math.floor(
          (smileHoldElapsedMs / spec.smileHoldMs) * spec.consecutiveSmileFrames
        );
      } else {
        smileFrameCount = Math.max(0, smileFrameCount - spec.frameDecay);
      }
      return DETECTION_STATES.FACE_DETECTED;
    }

    consecutiveSmileMisses = 0;

    if (useHoldTimer) {
      if (smileHoldStartMs === 0) {
        smileHoldStartMs = now;
      }
      lastPositiveSmileMs = now;
      smileHoldElapsedMs = Math.min(spec.smileHoldMs, Math.max(45, now - smileHoldStartMs));
      smileFrameCount = Math.min(
        spec.consecutiveSmileFrames,
        Math.floor((smileHoldElapsedMs / spec.smileHoldMs) * spec.consecutiveSmileFrames)
      );
      if (smileHoldElapsedMs >= spec.smileHoldMs) {
        isSmileLocked = true;
        return DETECTION_STATES.SMILE_LOCKED;
      }
      isSmileLocked = false;
      return DETECTION_STATES.SMILE_DETECTED;
    }

    smileFrameCount = Math.min(smileFrameCount + 1, spec.consecutiveSmileFrames);
    if (smileFrameCount >= spec.consecutiveSmileFrames) {
      isSmileLocked = true;
      return DETECTION_STATES.SMILE_LOCKED;
    }

    isSmileLocked = false;
    return DETECTION_STATES.SMILE_DETECTED;
  }

  /* ------------------------------------------------------------------------
     4B. YUNET + MOBILENET EXPRESSION HELPERS (112x112 Alignment + Softmax)
     ------------------------------------------------------------------------ */

  const EXPRESSIONS = [
    'angry',
    'disgust',
    'fearful',
    'happy',
    'neutral',
    'sad',
    'surprised',
  ];
  const HAPPY_ID = 3;
  const SURPRISED_ID = 6;

  // Alignment targets used by the official OpenCV Zoo FER model (112x112).
  const STD_POINTS = [
    [38.2946, 51.6963],
    [73.5318, 51.5014],
    [56.0252, 71.7366],
    [41.5493, 92.3655],
    [70.7299, 92.2041],
  ];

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
    if (sum <= 0) return arr.map(() => 0);
    return exps.map((v) => v / sum);
  }

  /**
   * Closed-form 2D similarity transform (scale + rotation + translation) from
   * 5 detected YuNet landmarks to MobileFaceNet's 112x112 STD_POINTS.
   */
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
    const tx = mdx - (a * msx - b * msy);
    const ty = mdy - (b * msx + a * msy);
    return [a, -b, tx, b, a, ty];
  }

  function analyzeBareTeethWithoutSmile(cv, alignedBgrMat, grayOutMat) {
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
   * Matches the AI developer's MobileFaceNet decision rules:
   * distinguishes genuine smiles (including simple/gentle smiles) from
   * surprised open-mouth frames, talking, bare teeth, and neutral faces.
   */
  function isGenuineSmile(probs, happyEmaVal, mouthWidthRatio, spec, mouthToEyeW = null, noseToMouth = null, bareTeeth = false) {
    if (!probs || probs.length < 7) {
      return { genuine: false, feedback: null, topName: 'unknown', happyProb: 0, surprisedProb: 0 };
    }
    const minHappy = typeof spec.minHappyProb === 'number' ? spec.minHappyProb : 0.38;
    const maxSurprised = typeof spec.maxSurprisedProb === 'number' ? spec.maxSurprisedProb : 0.16;
    const maxNegative = typeof spec.maxNegativeProb === 'number' ? spec.maxNegativeProb : 0.16;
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

    if (bareTeeth) {
      return { genuine: false, feedback: 'Smile naturally — don\'t just show teeth or open mouth', topName, happyProb: 0, surprisedProb };
    }
    if (mouthWidthRatio < minMouthWidth) {
      return { genuine: false, feedback: 'Smile wider — stretch mouth corners', topName, happyProb, surprisedProb };
    }
    if (surprisedProb >= maxSurprised || topName === 'surprised') {
      return { genuine: false, feedback: 'Mouth open — not a smile', topName, happyProb, surprisedProb };
    }
    if (negativeProb >= maxNegative || angryProb + disgustProb >= 0.10 || happyProb <= negativeProb * 2.5) {
      return { genuine: false, feedback: 'Relax & smile naturally', topName, happyProb, surprisedProb };
    }
    if (topIdx !== HAPPY_ID && !(topName === 'neutral' && happyProb >= minHappy && happyProb >= neutralProb * 0.72)) {
      return { genuine: false, feedback: 'Smile naturally to capture', topName, happyProb, surprisedProb };
    }
    if (happyProb < minHappy || happyEmaVal < Math.max(0.26, minHappy - 0.08)) {
      return {
        genuine: false,
        feedback: topName === 'neutral' ? 'Face locked — smile naturally' : 'Smile a bit more',
        topName,
        happyProb,
        surprisedProb,
      };
    }
    return { genuine: true, feedback: 'Smile confirmed — hold', topName, happyProb, surprisedProb };
  }

  function emitStateUpdate(state, extra = {}) {
    const spec = getSpec();
    currentDetectionState = state;
    if (typeof onStateChangeCallback === 'function') {
      onStateChangeCallback({
        state,
        smileFrameCount,
        requiredFrames: spec.consecutiveSmileFrames,
        smileHoldElapsedMs,
        requiredHoldMs: spec.smileHoldMs || 0,
        cooldownRemainingMs: Math.max(0, cooldownUntilMs - Date.now()),
        isSmileLocked,
        lightingStatus: extra.lightingStatus || 'good',
        meanBrightness: extra.meanBrightness ?? null,
        faceDetected: Boolean(extra.faceDetected),
        isFaceWellPositioned: Boolean(extra.isFaceWellPositioned),
        facePositionStatus: extra.facePositionStatus || 'None',
        faceRect: extra.faceRect || null,
        approxFaceWidthVideoPx: extra.approxFaceWidthVideoPx ?? 0,
        mouthRoi: extra.mouthRoi || null,
        canonRoi: extra.canonRoi || null,
        smileRect: extra.smileRect || null,
        smileActiveInFrame: Boolean(extra.smileActiveInFrame),
        rawSmileCount: extra.rawSmileCount ?? 0,
        validSmileCount: extra.validSmileCount ?? 0,
        happyProb: extra.happyProb ?? null,
        surprisedProb: extra.surprisedProb ?? null,
        happyEma: extra.happyEma ?? null,
        mouthWidthRatio: extra.mouthWidthRatio ?? null,
        smileFeedback: extra.smileFeedback || null,
        engine: extra.engine || 'haar',
      });
    }
  }

  /* ------------------------------------------------------------------------
     5. ORIENTATION-AWARE FRAME PROCESSING PIPELINE
     ------------------------------------------------------------------------ */

  const CANDIDATE_ROTATIONS = [0, 90, 270, 180];

  function getRotatedDimensions(procW, procH, angleDeg) {
    if (angleDeg === 90 || angleDeg === 270) {
      return { width: procH, height: procW };
    }
    return { width: procW, height: procH };
  }

  function unrotateRect(rect, angleDeg, procW, procH) {
    if (!rect || angleDeg === 0) return rect;
    if (angleDeg === 90) {
      return {
        x: rect.y,
        y: procH - (rect.x + rect.width),
        width: rect.height,
        height: rect.width,
      };
    }
    if (angleDeg === 270) {
      return {
        x: procW - (rect.y + rect.height),
        y: rect.x,
        width: rect.height,
        height: rect.width,
      };
    }
    if (angleDeg === 180) {
      return {
        x: procW - (rect.x + rect.width),
        y: procH - (rect.y + rect.height),
        width: rect.width,
        height: rect.height,
      };
    }
    return rect;
  }

  function rotateGray8UC1(cv, src, dst, angleDeg) {
    if (angleDeg === 0) return src;
    if (typeof cv.rotate === 'function') {
      const code =
        angleDeg === 90
          ? cv.ROTATE_90_CLOCKWISE
          : angleDeg === 270
            ? cv.ROTATE_90_COUNTERCLOCKWISE
            : cv.ROTATE_180;
      if (typeof code === 'number') {
        cv.rotate(src, dst, code);
        return dst;
      }
    }

    const w = src.cols;
    const h = src.rows;
    const srcData = src.data;
    const dstData = dst.data;

    if (angleDeg === 90) {
      for (let y = 0; y < h; y += 1) {
        const rowOff = y * w;
        const dstCol = h - 1 - y;
        for (let x = 0; x < w; x += 1) {
          dstData[x * h + dstCol] = srcData[rowOff + x];
        }
      }
    } else if (angleDeg === 270) {
      for (let y = 0; y < h; y += 1) {
        const rowOff = y * w;
        for (let x = 0; x < w; x += 1) {
          dstData[(w - 1 - x) * h + y] = srcData[rowOff + x];
        }
      }
    } else if (angleDeg === 180) {
      const total = w * h;
      for (let i = 0; i < total; i += 1) {
        dstData[total - 1 - i] = srcData[i];
      }
    }
    return dst;
  }

  function rotateColorMat(cv, src, dst, angleDeg) {
    if (angleDeg === 0) return src;
    if (typeof cv.rotate === 'function') {
      const code =
        angleDeg === 90
          ? cv.ROTATE_90_CLOCKWISE
          : angleDeg === 270
            ? cv.ROTATE_90_COUNTERCLOCKWISE
            : cv.ROTATE_180;
      if (typeof code === 'number') {
        cv.rotate(src, dst, code);
        return dst;
      }
    }
    return src;
  }

  function unrotatePoint(pt, angleDeg, procW, procH) {
    if (!pt || angleDeg === 0) return pt;
    const [x, y] = pt;
    if (angleDeg === 90) return [y, procH - x];
    if (angleDeg === 270) return [procW - y, x];
    if (angleDeg === 180) return [procW - x, procH - y];
    return pt;
  }

  function detectLargestYunetFaceAtAngle(cv, yunetDetector, spec, angleDeg, procW, procH, facesMat) {
    const { width: rotW, height: rotH } = getRotatedDimensions(procW, procH, angleDeg);
    let targetBgr = bgrMat;
    if (angleDeg !== 0) {
      ensureRotBgrMat(cv, rotW, rotH);
      targetBgr = rotateColorMat(cv, bgrMat, rotBgrMat, angleDeg);
    }

    const scoreThresh = typeof spec.yunetScoreThreshold === 'number' ? spec.yunetScoreThreshold : 0.75;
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
    if (rows === 0) {
      return { angleDeg, rotW, rotH, targetBgr, faceRot: null, landmarksRot: null, area: 0, score: 0 };
    }

    let bestRow = -1;
    let maxArea = 0;
    for (let r = 0; r < rows; r += 1) {
      const fw = facesMat.floatAt(r, 2);
      const fh = facesMat.floatAt(r, 3);
      const area = fw * fh;
      if (area > maxArea) {
        maxArea = area;
        bestRow = r;
      }
    }

    if (bestRow < 0) {
      return { angleDeg, rotW, rotH, targetBgr, faceRot: null, landmarksRot: null, area: 0, score: 0 };
    }

    const fx = facesMat.floatAt(bestRow, 0);
    const fy = facesMat.floatAt(bestRow, 1);
    const fw = facesMat.floatAt(bestRow, 2);
    const fh = facesMat.floatAt(bestRow, 3);
    const landmarksRot = [
      [facesMat.floatAt(bestRow, 4), facesMat.floatAt(bestRow, 5)],
      [facesMat.floatAt(bestRow, 6), facesMat.floatAt(bestRow, 7)],
      [facesMat.floatAt(bestRow, 8), facesMat.floatAt(bestRow, 9)],
      [facesMat.floatAt(bestRow, 10), facesMat.floatAt(bestRow, 11)],
      [facesMat.floatAt(bestRow, 12), facesMat.floatAt(bestRow, 13)],
    ];
    const score = facesMat.floatAt(bestRow, 14);

    return {
      angleDeg,
      rotW,
      rotH,
      targetBgr,
      faceRot: { x: fx, y: fy, width: fw, height: fh },
      landmarksRot,
      area: maxArea,
      score,
    };
  }

  function pickLargestFace(facesVec) {
    let maxArea = 0;
    let best = null;
    for (let i = 0; i < facesVec.size(); i += 1) {
      const c = facesVec.get(i);
      const area = c.width * c.height;
      if (area > maxArea) {
        maxArea = area;
        best = { x: c.x, y: c.y, width: c.width, height: c.height };
      }
    }
    return { face: best, area: maxArea };
  }

  function detectLargestFaceAtAngle(
    cv,
    faceClassifier,
    spec,
    angleDeg,
    procW,
    procH,
    faceMinSize,
    faceMaxSize,
    facesVec
  ) {
    const { width: rotW, height: rotH } = getRotatedDimensions(procW, procH, angleDeg);
    let targetEq = eqMat;
    let targetGray = grayMat;

    if (angleDeg !== 0) {
      ensureRotMats(cv, rotW, rotH);
      targetEq = rotateGray8UC1(cv, eqMat, rotEqMat, angleDeg);
    }

    faceClassifier.detectMultiScale(
      targetEq,
      facesVec,
      spec.face.scaleFactor,
      spec.face.minNeighbors,
      0,
      faceMinSize,
      faceMaxSize
    );

    if (facesVec.size() === 0 && spec.histogramEqualization) {
      if (angleDeg !== 0) {
        targetGray = rotateGray8UC1(cv, grayMat, rotGrayMat, angleDeg);
      }
      faceClassifier.detectMultiScale(
        targetGray,
        facesVec,
        spec.face.scaleFactor,
        spec.face.minNeighbors,
        0,
        faceMinSize,
        faceMaxSize
      );
    }

    const picked = pickLargestFace(facesVec);
    return {
      angleDeg,
      rotW,
      rotH,
      faceRot: picked.face,
      area: picked.area,
    };
  }

  function processFrame() {
    if (typeof document !== 'undefined' && document.hidden) return;
    const cascades = window.SmileCaptureCascades;
    if (!cascades || !cascades.areClassifiersReady()) return;
    if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
      return;
    }

    const cv = cascades.getCV();
    const { faceClassifier, smileClassifier, yunetDetector, ferNet } = cascades.getClassifiers();
    const spec = getSpec();
    const useAiEngine = Boolean(
      spec.useAiExpressionModel &&
        cascades.areAiModelsReady?.() &&
        yunetDetector &&
        ferNet
    );
    const useFastYunet = Boolean(
      !useAiEngine &&
        spec.useFastYunetHybrid !== false &&
        yunetDetector &&
        smileClassifier
    );
    if (!cv || (!useAiEngine && !useFastYunet && (!faceClassifier || !smileClassifier))) return;

    const videoW = videoEl.videoWidth;
    const videoH = videoEl.videoHeight;

    // 1. Resize to configured inference width while preserving aspect ratio
    const procW = Math.min(spec.frameResize, videoW);
    const procH = Math.max(1, Math.round(videoH * (procW / videoW)));

    if (processCanvas.width !== procW || processCanvas.height !== procH) {
      processCanvas.width = procW;
      processCanvas.height = procH;
    }

    processCtx.drawImage(videoEl, 0, 0, procW, procH);
    const imageData = processCtx.getImageData(0, 0, procW, procH);

    ensureMats(cv, procW, procH);
    srcMat.data.set(imageData.data);

    // 2. Grayscale conversion + mean brightness check before equalization
    cv.cvtColor(srcMat, grayMat, cv.COLOR_RGBA2GRAY);
    const meanBrightness = cv.mean(grayMat)[0];
    const lightingStatus = evaluateLighting(meanBrightness, spec);

    // 3. Histogram equalization
    if (spec.histogramEqualization) {
      cv.equalizeHist(grayMat, eqMat);
    } else {
      grayMat.copyTo(eqMat);
    }

    let facesVec = null;
    let smilesVec = null;
    let yunetFacesMat = null;
    let affineMat = null;
    let blobMat = null;
    let ferOutMat = null;

    let usedAngle = activeRotationDeg;
    let bestFaceRot = null;
    let rotW = procW;
    let rotH = procH;
    let bestFace = null;
    let mouthRoi = null;
    let canonRoi = null;
    let bestSmile = null;
    let isFaceWellPositioned = false;
    let facePositionStatus = 'None';
    let rawSmileCount = 0;
    let validSmileCount = 0;
    let happyProb = null;
    let surprisedProb = null;
    let mouthWidthRatio = null;
    let smileFeedback = null;

    try {
      if (useAiEngine || useFastYunet) {
        ensureAiMats(cv, procW, procH);
        cv.cvtColor(srcMat, bgrMat, cv.COLOR_RGBA2BGR);
        yunetFacesMat = new cv.Mat();

        let aiDet = detectLargestYunetFaceAtAngle(
          cv,
          yunetDetector,
          spec,
          activeRotationDeg,
          procW,
          procH,
          yunetFacesMat
        );

        if (!aiDet.faceRot) {
          workerNoFaceCounter += 1;
          if (workerNoFaceCounter % 10 === 0) {
            const remaining = CANDIDATE_ROTATIONS.filter((deg) => deg !== activeRotationDeg);
            const probeDeg = remaining[altProbeIndex % remaining.length];
            altProbeIndex += 1;
            const probe = detectLargestYunetFaceAtAngle(
              cv,
              yunetDetector,
              spec,
              probeDeg,
              procW,
              procH,
              yunetFacesMat
            );
            if (probe.faceRot) {
              aiDet = probe;
              activeRotationDeg = probe.angleDeg;
              workerNoFaceCounter = 0;
            }
          }
        } else {
          workerNoFaceCounter = 0;
        }

        usedAngle = aiDet.angleDeg;
        rotW = aiDet.rotW;
        rotH = aiDet.rotH;
        bestFaceRot = aiDet.faceRot;

        if (!bestFaceRot || !aiDet.landmarksRot) {
          happyEma = 0;
        } else if (useFastYunet) {
          bestFace = unrotateRect(bestFaceRot, usedAngle, procW, procH);
          facePositionStatus = evaluateFacePosition(bestFace, procW, procH, spec);
          isFaceWellPositioned = facePositionStatus === 'Centered';

          const pts = aiDet.landmarksRot;
          const eyeD = Math.max(1, Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]));
          const mouthW = Math.hypot(pts[3][0] - pts[4][0], pts[3][1] - pts[4][1]);
          mouthWidthRatio = mouthW / Math.max(bestFaceRot.width, 1);
          const mouthToEyeW = mouthW / eyeD;
          const mouthMidY = (pts[3][1] + pts[4][1]) * 0.5;
          const noseToMouth = (mouthMidY - pts[2][1]) / eyeD;

          const padX = Math.max(5, Math.round(0.08 * bestFaceRot.width));
          const padY = Math.max(4, Math.round(0.08 * bestFaceRot.height));
          const mx0 = Math.min(pts[3][0], pts[4][0]);
          const mx1 = Math.max(pts[3][0], pts[4][0]);
          const my0 = Math.min(pts[3][1], pts[4][1]);
          const my1 = Math.max(pts[3][1], pts[4][1]);
          mouthRoi = unrotateRect(
            {
              x: Math.max(0, mx0 - padX),
              y: Math.max(0, my0 - Math.floor(padY * 0.5)),
              width: Math.max(10, mx1 - mx0 + padX * 2),
              height: Math.max(8, my1 - my0 + Math.round(padY * 1.5)),
            },
            usedAngle,
            procW,
            procH
          );

          let haarHits = 0;
          const rx = Math.max(0, Math.floor(bestFace.x));
          const ry = Math.max(0, Math.floor(bestFace.y + bestFace.height * 0.48));
          const rw = Math.min(procW - rx, Math.floor(bestFace.width));
          const rh = Math.min(procH - ry, Math.floor(bestFace.height * 0.52));
          if (rw >= 24 && rh >= 14) {
            const canonW = 160;
            const canonH = Math.max(14, Math.round(canonW * (rh / rw)));
            ensureCanonMats(cv, canonW, canonH);
            const roiView = grayMat.roi(new cv.Rect(rx, ry, rw, rh));
            cv.resize(roiView, canonGrayMat, new cv.Size(canonW, canonH));
            roiView.delete();
            cv.equalizeHist(canonGrayMat, canonEqMat);
            smilesVec = new cv.RectVector();
            smileClassifier.detectMultiScale(
              canonEqMat,
              smilesVec,
              spec.smile.scaleFactor,
              spec.smile.minNeighbors,
              0,
              new cv.Size(28, 14),
              new cv.Size(0, 0)
            );
            haarHits = smilesVec.size();
          }

          const minMouthFace = typeof spec.mouthWidthMin === 'number' ? spec.mouthWidthMin : 0.35;
          const minMouthEye = typeof spec.mouthToEyeMin === 'number' ? spec.mouthToEyeMin : 0.82;
          const maxNoseMouth = typeof spec.noseToMouthMax === 'number' ? spec.noseToMouthMax : 0.50;
          const wideEnough = mouthWidthRatio >= minMouthFace && mouthToEyeW >= minMouthEye;
          const liftedSmile = noseToMouth <= maxNoseMouth;
          const strongClosedSmile =
            mouthWidthRatio >= minMouthFace + 0.05 &&
            mouthToEyeW >= minMouthEye + 0.04 &&
            noseToMouth <= maxNoseMouth - 0.03;

          rawSmileCount = 1;
          if (!wideEnough) {
            smileFeedback = 'Smile wider';
          } else if (!liftedSmile) {
            smileFeedback = 'Mouth open — smile naturally';
          } else if (haarHits > 0 || strongClosedSmile) {
            validSmileCount = Math.max(1, haarHits);
            bestSmile = mouthRoi;
            smileFeedback = 'Smile confirmed — hold';
          } else {
            smileFeedback = 'Smile a bit more';
          }
        } else {
          bestFace = unrotateRect(bestFaceRot, usedAngle, procW, procH);
          facePositionStatus = evaluateFacePosition(bestFace, procW, procH, spec);
          isFaceWellPositioned = facePositionStatus === 'Centered';

          const landmarksRot = aiDet.landmarksRot;
          const eyeD = Math.max(
            1,
            Math.hypot(landmarksRot[0][0] - landmarksRot[1][0], landmarksRot[0][1] - landmarksRot[1][1])
          );
          const mouthR = landmarksRot[3];
          const mouthL = landmarksRot[4];
          const mouthW = Math.hypot(mouthR[0] - mouthL[0], mouthR[1] - mouthL[1]);
          mouthWidthRatio = mouthW / Math.max(bestFaceRot.width, 1);
          const mouthToEyeW = mouthW / eyeD;
          const mouthMidY = (mouthR[1] + mouthL[1]) * 0.5;
          const noseToMouth = (mouthMidY - landmarksRot[2][1]) / eyeD;

          const M = computeSimilarityTransform(landmarksRot, STD_POINTS);
          if (M) {
            affineMat = cv.matFromArray(2, 3, cv.CV_64FC1, M);
            cv.warpAffine(
              aiDet.targetBgr,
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
            ferOutMat = ferNet.forward();

            const probs = softmax(ferOutMat.data32F);
            const bareTeeth = analyzeBareTeethWithoutSmile(cv, alignedMat, alignedGrayMat);
            bareTeethStreak = bareTeeth ? bareTeethStreak + 1 : 0;
            const effectiveBareTeeth = bareTeeth && (!mainWasGenuine || bareTeethStreak >= 2);
            const alpha = typeof spec.emaAlpha === 'number' ? spec.emaAlpha : 0.45;
            happyProb = effectiveBareTeeth ? 0 : (probs[HAPPY_ID] || 0);
            surprisedProb = probs[SURPRISED_ID] || 0;
            happyEma = effectiveBareTeeth ? 0 : happyEma === 0 ? happyProb : alpha * happyProb + (1 - alpha) * happyEma;

            const decision = isGenuineSmile(probs, happyEma, mouthWidthRatio, spec, mouthToEyeW, noseToMouth, effectiveBareTeeth);
            mainWasGenuine = decision.genuine;
            smileFeedback = decision.feedback;

            const padX = Math.max(6, Math.round(0.08 * bestFaceRot.width));
            const padY = Math.max(4, Math.round(0.08 * bestFaceRot.height));
            const mx0 = Math.min(mouthR[0], mouthL[0]);
            const mx1 = Math.max(mouthR[0], mouthL[0]);
            const my0 = Math.min(mouthR[1], mouthL[1]);
            const my1 = Math.max(mouthR[1], mouthL[1]);
            const mouthBoxRot = {
              x: Math.max(0, mx0 - padX),
              y: Math.max(0, my0 - Math.floor(padY * 0.5)),
              width: Math.max(12, mx1 - mx0 + padX * 2),
              height: Math.max(10, my1 - my0 + Math.round(padY * 1.5)),
            };
            mouthRoi = unrotateRect(mouthBoxRot, usedAngle, procW, procH);
            rawSmileCount = 1;

            if (decision.genuine) {
              validSmileCount = 1;
              bestSmile = mouthRoi;
            }
          } else {
            smileFeedback = 'Face the camera';
          }
        }
      } else {
        facesVec = new cv.RectVector();
        const faceMinSize = new cv.Size(spec.face.minSize, spec.face.minSize);
        const faceMaxSize = new cv.Size(0, 0);

        // 4. Face detection on equalized grayscale frame (with raw gray fallback
        //    and ±90°/180° orientation fallback when portrait lock keeps stream sideways).
        let detection = detectLargestFaceAtAngle(
          cv,
          faceClassifier,
          spec,
          activeRotationDeg,
          procW,
          procH,
          faceMinSize,
          faceMaxSize,
          facesVec
        );

        if (!detection.faceRot) {
          const remaining = CANDIDATE_ROTATIONS.filter((deg) => deg !== activeRotationDeg);
          for (let r = 0; r < remaining.length; r += 1) {
            const probe = detectLargestFaceAtAngle(
              cv,
              faceClassifier,
              spec,
              remaining[r],
              procW,
              procH,
              faceMinSize,
              faceMaxSize,
              facesVec
            );
            if (probe.faceRot) {
              detection = probe;
              activeRotationDeg = probe.angleDeg;
              break;
            }
          }
        } else if (noSmileWithFaceTicks >= 5 && noSmileWithFaceTicks % 5 === 0) {
          const remaining = CANDIDATE_ROTATIONS.filter((deg) => deg !== activeRotationDeg);
          const probeDeg = remaining[altProbeIndex % remaining.length];
          altProbeIndex += 1;
          const probe = detectLargestFaceAtAngle(
            cv,
            faceClassifier,
            spec,
            probeDeg,
            procW,
            procH,
            faceMinSize,
            faceMaxSize,
            facesVec
          );
          if (probe.faceRot && probe.area >= detection.area * 1.4) {
            detection = probe;
            activeRotationDeg = probe.angleDeg;
          }
        }

        usedAngle = detection.angleDeg;
        rotW = detection.rotW;
        rotH = detection.rotH;
        bestFaceRot = detection.faceRot;
        bestFace = bestFaceRot ? unrotateRect(bestFaceRot, usedAngle, procW, procH) : null;

        facePositionStatus = evaluateFacePosition(bestFace, procW, procH, spec);
        isFaceWellPositioned = facePositionStatus === 'Centered';

        // 5. Canonical-size mouth ROI cropped upright from full-resolution raw <video>
        if (bestFaceRot && bestFaceRot.width >= spec.face.minSize && roiCtx) {
          const roiXRot = Math.max(0, bestFaceRot.x);
          const halfH = Math.floor(bestFaceRot.height * 0.5);
          const roiYRot = Math.max(0, bestFaceRot.y + halfH);
          const roiWRot = Math.min(bestFaceRot.width, rotW - roiXRot);
          const roiHRot = Math.min(bestFaceRot.height - halfH, rotH - roiYRot);

          const smileMinW = spec.smile.minSize;
          const smileMinH = spec.smile.minHeight ?? spec.smile.minSize;

          if (roiWRot > 0 && roiHRot > 0) {
            const k = videoW / procW;
            const mouthRoiRot = { x: roiXRot, y: roiYRot, width: roiWRot, height: roiHRot };
            const mouthRoi0 = unrotateRect(mouthRoiRot, usedAngle, procW, procH);
            const canonW = spec.smileRoiCanonicalWidth || 240;
            const canonH = Math.max(1, Math.round(canonW * (roiHRot / roiWRot)));

            if (canonW >= smileMinW && canonH >= smileMinH) {
              mouthRoi = mouthRoi0;
              canonRoi = { width: canonW, height: canonH };

              if (roiCanvas.width !== canonW || roiCanvas.height !== canonH) {
                roiCanvas.width = canonW;
                roiCanvas.height = canonH;
              }
              roiCtx.save();
              roiCtx.setTransform(1, 0, 0, 1, 0, 0);
              roiCtx.imageSmoothingEnabled = true;
              roiCtx.imageSmoothingQuality = 'high';
              if (usedAngle === 0) {
                roiCtx.drawImage(
                  videoEl,
                  mouthRoi0.x * k,
                  mouthRoi0.y * k,
                  mouthRoi0.width * k,
                  mouthRoi0.height * k,
                  0,
                  0,
                  canonW,
                  canonH
                );
              } else {
                roiCtx.translate(canonW * 0.5, canonH * 0.5);
                roiCtx.rotate((usedAngle * Math.PI) / 180);
                const drawW = usedAngle === 90 || usedAngle === 270 ? canonH : canonW;
                const drawH = usedAngle === 90 || usedAngle === 270 ? canonW : canonH;
                roiCtx.drawImage(
                  videoEl,
                  mouthRoi0.x * k,
                  mouthRoi0.y * k,
                  mouthRoi0.width * k,
                  mouthRoi0.height * k,
                  -drawW * 0.5,
                  -drawH * 0.5,
                  drawW,
                  drawH
                );
              }
              roiCtx.restore();

              const roiImageData = roiCtx.getImageData(0, 0, canonW, canonH);
              ensureCanonMats(cv, canonW, canonH);
              canonSrcMat.data.set(roiImageData.data);
              cv.cvtColor(canonSrcMat, canonGrayMat, cv.COLOR_RGBA2GRAY);
              if (spec.smileRoiLocalEqualize) {
                cv.equalizeHist(canonGrayMat, canonEqMat);
              } else {
                canonGrayMat.copyTo(canonEqMat);
              }

              smilesVec = new cv.RectVector();
              const smileMinSize = new cv.Size(smileMinW, smileMinH);
              const smileMaxSize = new cv.Size(0, 0);

              smileClassifier.detectMultiScale(
                canonEqMat,
                smilesVec,
                spec.smile.scaleFactor,
                spec.smile.minNeighbors,
                0,
                smileMinSize,
                smileMaxSize
              );

              if (smilesVec.size() === 0 && spec.smileRoiLocalEqualize) {
                smileClassifier.detectMultiScale(
                  canonGrayMat,
                  smilesVec,
                  spec.smile.scaleFactor,
                  spec.smile.minNeighbors,
                  0,
                  smileMinSize,
                  smileMaxSize
                );
              }

              rawSmileCount = smilesVec.size();
              const scaleBackX = roiWRot / canonW;
              const scaleBackY = roiHRot / canonH;
              let maxSmileArea = 0;

              for (let j = 0; j < rawSmileCount; j += 1) {
                const smileCandidate = smilesVec.get(j);
                if (!isValidSmileCandidate(smileCandidate, canonW, canonH, { width: canonW }, spec)) {
                  continue;
                }
                validSmileCount += 1;
                const smileArea = smileCandidate.width * smileCandidate.height;
                if (smileArea > maxSmileArea) {
                  maxSmileArea = smileArea;
                  const smileRot = {
                    x: roiXRot + smileCandidate.x * scaleBackX,
                    y: roiYRot + smileCandidate.y * scaleBackY,
                    width: smileCandidate.width * scaleBackX,
                    height: smileCandidate.height * scaleBackY,
                  };
                  bestSmile = unrotateRect(smileRot, usedAngle, procW, procH);
                }
              }
            }
          }
        }

        if (bestFaceRot && !bestSmile) {
          noSmileWithFaceTicks += 1;
        } else {
          noSmileWithFaceTicks = 0;
        }
      }
    } finally {
      // Strictly delete temporary OpenCV allocations every frame (persistent Mats reused & freed on stop)
      if (smilesVec && typeof smilesVec.delete === 'function') smilesVec.delete();
      if (facesVec && typeof facesVec.delete === 'function') facesVec.delete();
      if (yunetFacesMat && typeof yunetFacesMat.delete === 'function') yunetFacesMat.delete();
      if (affineMat && typeof affineMat.delete === 'function') affineMat.delete();
      if (blobMat && typeof blobMat.delete === 'function') blobMat.delete();
      if (ferOutMat && typeof ferOutMat.delete === 'function') ferOutMat.delete();
    }

    const now = Date.now();
    const elapsedDtMs = lastTickTimeMs > 0
      ? Math.min(Math.max(now - lastTickTimeMs, 0), 300)
      : spec.detectionIntervalMs;
    lastTickTimeMs = now;

    const nextState = updateTemporalStability(
      isFaceWellPositioned,
      Boolean(bestSmile),
      spec,
      elapsedDtMs
    );
    renderDetections(bestFace, bestSmile, isFaceWellPositioned, procW, procH, videoW, videoH);
    emitStateUpdate(nextState, {
      lightingStatus,
      meanBrightness,
      faceDetected: Boolean(bestFace),
      isFaceWellPositioned,
      facePositionStatus,
      faceRect: bestFace,
      approxFaceWidthVideoPx: bestFace ? Math.round(bestFace.width * (videoW / procW)) : 0,
      mouthRoi,
      canonRoi,
      smileRect: bestSmile,
      smileActiveInFrame: Boolean(bestSmile),
      rawSmileCount,
      validSmileCount,
      happyProb,
      surprisedProb,
      happyEma,
      mouthWidthRatio,
      smileFeedback,
      engine: useAiEngine ? 'yunet+fer' : useFastYunet ? 'yunet+haar' : 'haar',
    });
  }

  function handleFerMessage(event) {
    const data = event.data;
    if (!data) return;
    const slot = attachedFerPool.get(event.currentTarget);
    if (slot) slot.busy = false;
    if (data.type === 'fer-error') {
      return;
    }
    if (data.type !== 'fer-result') return;
    if (typeof data.epoch === 'number' && data.epoch !== ferEpoch) {
      return;
    }
    if (typeof data.seq === 'number' && data.seq < ferLastCompletedSeq) {
      return;
    }
    if (typeof data.seq === 'number') {
      ferLastCompletedSeq = data.seq;
    }
    const isGenuine = Boolean(data.genuine);
    ferDecision = {
      genuine: isGenuine,
      genuineStreak: isGenuine ? (ferDecision.genuineStreak || 0) + 1 : 0,
      bareTeethStreak: typeof data.bareTeethStreak === 'number' ? data.bareTeethStreak : 0,
      feedback: data.feedback || null,
      happyProb: data.happyProb ?? null,
      surprisedProb: data.surprisedProb ?? null,
      happyEma: data.happyEma ?? 0,
      updatedAt: Date.now(),
      epoch: ferEpoch,
    };
  }

  function syncFerPoolListeners() {
    const pool = window.SmileCaptureCascades?.getFerWorkers?.() || [];
    for (let i = 0; i < pool.length; i += 1) {
      const w = pool[i];
      if (w && !attachedFerPool.has(w)) {
        w.addEventListener('message', handleFerMessage);
        attachedFerPool.set(w, { busy: false, busySinceMs: 0 });
      }
    }
    return pool;
  }

  function resetFerState() {
    ferEpoch += 1;
    ferDispatchSeq = 0;
    ferLastCompletedSeq = 0;
    lastFerDispatchMs = 0;
    ferDecision = {
      genuine: false,
      genuineStreak: 0,
      bareTeethStreak: 0,
      feedback: null,
      happyProb: null,
      surprisedProb: null,
      happyEma: 0,
      updatedAt: 0,
      epoch: ferEpoch,
    };
    attachedFerPool.forEach((slot, worker) => {
      slot.busy = false;
      try {
        worker.postMessage({ type: 'reset' });
      } catch {
        // Ignore
      }
    });
  }

  function handleWorkerMessage(event) {
    const data = event.data;
    if (!data) return;
    if (data.type === 'frame-error') {
      workerBusy = false;
      return;
    }
    if (data.type !== 'frame-result') return;
    workerBusy = false;
    if (!isRunning) return;

    const spec = getSpec();
    const now = Date.now();
    const elapsedDtMs = lastTickTimeMs > 0
      ? Math.min(Math.max(now - lastTickTimeMs, 0), 300)
      : spec.detectionIntervalMs;
    lastTickTimeMs = now;

    // Track the person's neutral mouth geometry on every frame (no FER needed).
    if (data.bestFace && typeof data.mouthToEyeW === 'number' && typeof data.noseToMouth === 'number') {
      geomLostSinceMs = 0;
      if (!geomSmooth) {
        geomSmooth = { w: data.mouthToEyeW, n: data.noseToMouth };
      } else {
        geomSmooth.w = geomSmooth.w * 0.6 + data.mouthToEyeW * 0.4;
        geomSmooth.n = geomSmooth.n * 0.6 + data.noseToMouth * 0.4;
      }
      const rise = typeof spec.baselineRiseRate === 'number' ? spec.baselineRiseRate : 0.004;
      const fall = typeof spec.baselineFallRate === 'number' ? spec.baselineFallRate : 0.3;
      if (!geomBase) {
        geomBase = { w: geomSmooth.w, n: geomSmooth.n, count: 1 };
      } else {
        geomBase.count += 1;
        // mouth width: baseline = narrowest resting width; nose-mouth distance: baseline = largest
        geomBase.w += (geomSmooth.w - geomBase.w) * (geomSmooth.w < geomBase.w ? fall : rise);
        geomBase.n += (geomSmooth.n - geomBase.n) * (geomSmooth.n > geomBase.n ? fall : rise);
      }
    } else {
      if (!geomLostSinceMs) geomLostSinceMs = now;
      if (now - geomLostSinceMs > 1000) {
        geomBase = null;
        geomSmooth = null;
      }
    }

    const inCooldown = now < cooldownUntilMs;
    const minMouthWidth = typeof spec.mouthWidthMin === 'number' ? spec.mouthWidthMin : 0.28;
    const ferPool = syncFerPoolListeners();
    const ferWorker = ferPool[0] || window.SmileCaptureCascades?.getFerWorker?.();
    const hasWideMouth = Boolean(data.bestFace && (data.mouthWidthRatio || 0) >= minMouthWidth);

    if (inCooldown || !data.bestFace || !data.isFaceWellPositioned) {
      resetFerState();
    } else if (!hasWideMouth) {
      ferDecision = {
        ...ferDecision,
        genuine: false,
        genuineStreak: 0,
        bareTeethStreak: 0,
        feedback: 'Smile wider — stretch mouth corners',
        happyProb: 0,
        happyEma: 0,
        updatedAt: now,
        epoch: ferEpoch,
      };
    } else if (
      ferWorker &&
      data.landmarksProc &&
      lastProcData &&
      (lastFerDispatchMs === 0 || now - lastFerDispatchMs >= 200)
    ) {
      let idleWorker = null;
      let idleSlot = null;
      const startIdx = ferDispatchSeq % Math.max(1, ferPool.length);
      for (let i = 0; i < ferPool.length; i += 1) {
        const candidate = ferPool[(startIdx + i) % ferPool.length];
        const slot = attachedFerPool.get(candidate);
        if (slot && (!slot.busy || now - slot.busySinceMs > 4000)) {
          idleWorker = candidate;
          idleSlot = slot;
          break;
        }
      }
      if (idleWorker && idleSlot) {
        const ferCopy = new Uint8ClampedArray(lastProcData);
        idleSlot.busy = true;
        idleSlot.busySinceMs = now;
        lastFerDispatchMs = now;
        ferDispatchSeq += 1;
        idleWorker.postMessage(
          {
            type: 'classify',
            buffer: ferCopy.buffer,
            width: lastProcW,
            height: lastProcH,
            landmarks: data.landmarksProc,
            mouthWidthRatio: data.mouthWidthRatio,
            mouthToEyeW: data.mouthToEyeW,
            noseToMouth: data.noseToMouth,
            geomBase: geomBase ? { w: geomBase.w, n: geomBase.n, count: geomBase.count } : null,
            epoch: ferEpoch,
            seq: ferDispatchSeq,
            prevState: {
              happyEma: ferDecision.happyEma || 0,
              bareTeethStreak: ferDecision.bareTeethStreak || 0,
              wasGenuine: Boolean(ferDecision.genuine),
            },
            spec: {
              minHappyProb: spec.minHappyProb,
              maxSurprisedProb: spec.maxSurprisedProb,
              maxNegativeProb: spec.maxNegativeProb,
              mouthWidthMin: spec.mouthWidthMin,
              emaAlpha: spec.emaAlpha,
              baselineMinSamples: spec.baselineMinSamples,
              smileWidthGain: spec.smileWidthGain,
              smileCornerLift: spec.smileCornerLift,
              smileHysteresis: spec.smileHysteresis,
              debugSmile: spec.debugSmile,
            },
          },
          [ferCopy.buffer]
        );
      }
    }

    const ferFresh =
      !inCooldown &&
      ferDecision.epoch === ferEpoch &&
      ferDecision.updatedAt > 0 &&
      now - ferDecision.updatedAt <= 1500;
    const smileActive = Boolean(
      data.bestFace &&
      data.isFaceWellPositioned &&
      ferFresh &&
      ferDecision.genuine
    );
    const activeSmileRect = smileActive ? data.mouthRoi : null;

    let nextState = updateTemporalStability(
      Boolean(data.isFaceWellPositioned),
      smileActive,
      spec,
      elapsedDtMs
    );
    // Require at least 2 consecutive genuine FER classifications before locking capture
    if (nextState === DETECTION_STATES.SMILE_LOCKED && ferWorker && ferDecision.genuineStreak < 2) {
      isSmileLocked = false;
      nextState = DETECTION_STATES.SMILE_DETECTED;
    }

    renderDetections(
      data.bestFace,
      activeSmileRect,
      Boolean(data.isFaceWellPositioned),
      data.procW,
      data.procH,
      data.videoW,
      data.videoH
    );

    emitStateUpdate(nextState, {
      lightingStatus: data.lightingStatus || 'good',
      meanBrightness: data.meanBrightness ?? null,
      faceDetected: Boolean(data.bestFace),
      isFaceWellPositioned: Boolean(data.isFaceWellPositioned),
      facePositionStatus: data.facePositionStatus || 'None',
      faceRect: data.bestFace,
      approxFaceWidthVideoPx: data.bestFace
        ? Math.round(data.bestFace.width * (data.videoW / data.procW))
        : 0,
      mouthRoi: data.mouthRoi || null,
      canonRoi: null,
      smileRect: activeSmileRect,
      smileActiveInFrame: smileActive,
      rawSmileCount: data.bestFace ? 1 : 0,
      validSmileCount: smileActive ? 1 : 0,
      happyProb: ferDecision.happyProb,
      surprisedProb: ferDecision.surprisedProb,
      happyEma: ferDecision.happyEma,
      mouthWidthRatio: data.mouthWidthRatio ?? null,
      smileFeedback: smileActive ? 'Smile confirmed — hold' : ferDecision.feedback,
      engine: ferWorker ? 'parallel-yunet+fer' : data.engine || 'worker-yunet',
    });
  }

  function dispatchWorkerFrame() {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (workerBusy && Date.now() - workerBusySinceMs < 3000) return;
    const cascades = window.SmileCaptureCascades;
    const worker = cascades?.getWorker?.();
    if (!worker || !cascades.areClassifiersReady()) return;
    if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
      return;
    }

    const spec = getSpec();
    const videoW = videoEl.videoWidth;
    const videoH = videoEl.videoHeight;
    const procW = Math.min(spec.frameResize, videoW);
    const procH = Math.max(1, Math.round(videoH * (procW / videoW)));

    if (processCanvas.width !== procW || processCanvas.height !== procH) {
      processCanvas.width = procW;
      processCanvas.height = procH;
    }

    processCtx.drawImage(videoEl, 0, 0, procW, procH);
    const imageData = processCtx.getImageData(0, 0, procW, procH);

    // Keep lightweight copy for async FER worker before transferring tracker buffer
    if (!lastProcData || lastProcData.length !== imageData.data.length) {
      lastProcData = new Uint8ClampedArray(imageData.data.length);
    }
    lastProcData.set(imageData.data);
    lastProcW = procW;
    lastProcH = procH;

    const buffer = imageData.data.buffer;

    workerBusy = true;
    workerBusySinceMs = Date.now();
    worker.postMessage(
      {
        type: 'frame',
        buffer,
        width: procW,
        height: procH,
        videoW,
        videoH,
        spec: {
          lowLightThreshold: spec.lowLightThreshold,
          highLightThreshold: spec.highLightThreshold,
          faceCenterToleranceX: spec.faceCenterToleranceX,
          faceCenterToleranceY: spec.faceCenterToleranceY,
          minCenteredFaceSize: spec.minCenteredFaceSize,
          yunetScoreThreshold: spec.yunetScoreThreshold,
        },
      },
      [buffer]
    );
  }

  function scheduleNextTick(token) {
    if (!isRunning || token !== loopToken) return;

    const intervalMs = getSpec().detectionIntervalMs;
    loopTimerId = window.setTimeout(() => {
      if (!isRunning || token !== loopToken) return;
      try {
        if (window.SmileCaptureCascades?.isWorkerMode?.()) {
          dispatchWorkerFrame();
        } else {
          processFrame();
        }
      } catch (err) {
        console.warn('Detection frame skipped:', err);
      }
      scheduleNextTick(token);
    }, intervalMs);
  }

  /* ------------------------------------------------------------------------
     6. PUBLIC CONTROLLER API
     ------------------------------------------------------------------------ */

  function configure({ video, preview, overlayCanvas, onStateChange }) {
    videoEl = video || null;
    previewEl = preview || null;
    overlayCanvasEl = overlayCanvas || null;
    overlayCtx = overlayCanvasEl ? overlayCanvasEl.getContext('2d') : null;
    onStateChangeCallback = typeof onStateChange === 'function' ? onStateChange : null;
  }

  function setMirrored(mirrored) {
    isMirroredPreview = Boolean(mirrored);
  }

  function startDetection() {
    if (isRunning) return;
    if (!window.SmileCaptureCascades?.areClassifiersReady()) return;
    if (!videoEl) return;

    isRunning = true;
    workerBusy = false;
    workerNoFaceCounter = 0;
    const token = ++loopToken;

    const worker = window.SmileCaptureCascades?.getWorker?.();
    if (worker && attachedWorker !== worker) {
      if (attachedWorker) {
        attachedWorker.removeEventListener('message', handleWorkerMessage);
      }
      worker.addEventListener('message', handleWorkerMessage);
      attachedWorker = worker;
    }

    syncFerPoolListeners();

    resetFerState();
    geomBase = null;
    geomSmooth = null;
    geomLostSinceMs = 0;
    smileFrameCount = 0;
    smileHoldElapsedMs = 0;
    smileHoldStartMs = 0;
    lastPositiveSmileMs = 0;
    happyEma = 0;
    bareTeethStreak = 0;
    mainWasGenuine = false;
    consecutiveFaceMisses = 0;
    consecutiveSmileMisses = 0;
    noSmileWithFaceTicks = 0;
    altProbeIndex = 0;
    activeRotationDeg = 0;
    lastTickTimeMs = 0;
    isSmileLocked = false;
    emitStateUpdate(DETECTION_STATES.CAMERA_READY);
    startOverlayAnimLoop();
    scheduleNextTick(token);
  }

  function stopDetection() {
    isRunning = false;
    workerBusy = false;
    workerNoFaceCounter = 0;
    loopToken += 1;
    stopOverlayAnimLoop();

    if (attachedWorker) {
      attachedWorker.removeEventListener('message', handleWorkerMessage);
      attachedWorker = null;
    }
    attachedFerPool.forEach((slot, ferW) => {
      ferW.removeEventListener('message', handleFerMessage);
    });
    attachedFerPool.clear();

    if (loopTimerId !== null) {
      window.clearTimeout(loopTimerId);
      loopTimerId = null;
    }

    smileFrameCount = 0;
    smileHoldElapsedMs = 0;
    smileHoldStartMs = 0;
    lastPositiveSmileMs = 0;
    happyEma = 0;
    bareTeethStreak = 0;
    mainWasGenuine = false;
    consecutiveFaceMisses = 0;
    consecutiveSmileMisses = 0;
    noSmileWithFaceTicks = 0;
    altProbeIndex = 0;
    activeRotationDeg = 0;
    lastTickTimeMs = 0;
    cooldownUntilMs = 0;
    isSmileLocked = false;
    clearOverlay();
    releaseReusableMats();
    emitStateUpdate(DETECTION_STATES.IDLE);
  }

  function setCooldownUntil(timestampMs) {
    cooldownUntilMs = Math.max(0, Number(timestampMs) || 0);
    if (Date.now() < cooldownUntilMs) {
      smileFrameCount = 0;
      smileHoldElapsedMs = 0;
      smileHoldStartMs = 0;
      lastPositiveSmileMs = 0;
      happyEma = 0;
      bareTeethStreak = 0;
      mainWasGenuine = false;
      consecutiveFaceMisses = 0;
      consecutiveSmileMisses = 0;
      isSmileLocked = false;
      resetFerState();
    }
  }

  function getState() {
    return {
      state: currentDetectionState,
      smileFrameCount,
      requiredFrames: getSpec().consecutiveSmileFrames,
      smileHoldElapsedMs,
      requiredHoldMs: getSpec().smileHoldMs || 0,
      cooldownRemainingMs: Math.max(0, cooldownUntilMs - Date.now()),
      isSmileLocked,
      isRunning,
    };
  }

  window.addEventListener('pagehide', stopDetection);
  window.addEventListener('beforeunload', stopDetection);

  window.SmileCaptureDetection = {
    DETECTION_STATES,
    configure,
    setMirrored,
    setCooldownUntil,
    startDetection,
    stopDetection,
    getState,
    _internal: {
      updateTemporalStability: (hasCenteredFace, hasSmile, elapsedDtMs) =>
        updateTemporalStability(hasCenteredFace, hasSmile, getSpec(), elapsedDtMs),
      mapRectToOverlay,
      renderDetections,
      getRotatedDimensions,
      unrotateRect,
      rotateGray8UC1,
      isFaceWithinCenter: (faceRect, procW, procH) =>
        isFaceWithinCenter(faceRect, procW, procH, getSpec()),
      isValidSmileCandidate: (candidate, roiW, roiH, faceRect) =>
        isValidSmileCandidate(candidate, roiW, roiH, faceRect, getSpec()),
      evaluateLighting: (meanBrightness) => evaluateLighting(meanBrightness, getSpec()),
      softmax,
      computeSimilarityTransform,
      isGenuineSmile: (probs, happyEmaVal, mouthWidthRatio, mouthToEyeW = null, noseToMouth = null) =>
        isGenuineSmile(probs, happyEmaVal, mouthWidthRatio, getSpec(), mouthToEyeW, noseToMouth),
      processFrame,
      resetStability: () => {
        smileFrameCount = 0;
        smileHoldElapsedMs = 0;
        smileHoldStartMs = 0;
        lastPositiveSmileMs = 0;
        happyEma = 0;
        bareTeethStreak = 0;
        mainWasGenuine = false;
        consecutiveFaceMisses = 0;
        consecutiveSmileMisses = 0;
        noSmileWithFaceTicks = 0;
        altProbeIndex = 0;
        activeRotationDeg = 0;
        isSmileLocked = false;
        resetFerState();
      },
    },
  };

  Object.defineProperty(window.SmileCaptureDetection, 'DETECTION_CONFIG', {
    get: getSpec,
    enumerable: true,
  });
})();
