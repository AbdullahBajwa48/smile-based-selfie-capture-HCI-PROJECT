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

  let canonSrcMat = null;
  let canonGrayMat = null;
  let canonEqMat = null;
  let allocatedCanonW = 0;
  let allocatedCanonH = 0;

  let isRunning = false;
  let loopTimerId = null;
  let loopToken = 0;

  let smileFrameCount = 0;
  let smileHoldElapsedMs = 0;
  let consecutiveFaceMisses = 0;
  let consecutiveSmileMisses = 0;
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
    releaseCanonMats();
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

  /* ------------------------------------------------------------------------
     3. OVERLAY VISUALIZATION (Mirrored & Responsive object-fit: cover math)
     ------------------------------------------------------------------------ */

  function clearOverlay() {
    if (!overlayCanvasEl || !overlayCtx || !overlayHasContent) return;
    overlayCtx.clearRect(0, 0, overlayCanvasEl.width, overlayCanvasEl.height);
    overlayHasContent = false;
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

  function drawLabeledBox(ctx, box, strokeColor, fillColor, label, dashed = false) {
    ctx.save();
    ctx.lineWidth = dashed ? 1.8 : 2.5;
    ctx.strokeStyle = strokeColor;
    ctx.fillStyle = fillColor;
    if (dashed && typeof ctx.setLineDash === 'function') {
      ctx.setLineDash([6, 4]);
    }

    const radius = 10;
    const x = Math.round(box.x) + 0.5;
    const y = Math.round(box.y) + 0.5;
    const w = Math.max(0, Math.round(box.width));
    const h = Math.max(0, Math.round(box.height));

    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, radius);
    } else {
      ctx.rect(x, y, w, h);
    }
    ctx.fill();
    ctx.stroke();

    if (dashed && typeof ctx.setLineDash === 'function') {
      ctx.setLineDash([]);
    }

    ctx.font = '600 11px Inter, system-ui, sans-serif';
    const textWidth = ctx.measureText(label).width;
    const tagW = textWidth + 14;
    const tagH = 20;
    const tagX = Math.max(4, x);
    const tagY = y - tagH - 4 >= 4 ? y - tagH - 4 : y + 4;

    ctx.fillStyle = strokeColor;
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

  function renderDetections(faceRect, mouthRoi, smileRect, isCentered, procW, procH, videoW, videoH) {
    if (!overlayCanvasEl || !overlayCtx || !previewEl) return;

    if (!faceRect && !mouthRoi && !smileRect) {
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
        faceColor = isSmileLocked ? '#10B98A' : '#38BDF8';
        faceFill = isSmileLocked
          ? 'rgba(16, 185, 138, 0.06)'
          : 'rgba(56, 189, 248, 0.05)';
        faceLabel = 'Face';
      }

      drawLabeledBox(overlayCtx, faceBox, faceColor, faceFill, faceLabel);
    }

    if (mouthRoi) {
      const roiBox = mapRectToOverlay(
        mouthRoi,
        procW,
        procH,
        videoW,
        videoH,
        viewW,
        viewH,
        isMirroredPreview
      );
      drawLabeledBox(
        overlayCtx,
        roiBox,
        '#A78BFA',
        'rgba(167, 139, 250, 0.05)',
        'Mouth ROI',
        true
      );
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

      const smileColor = isSmileLocked ? '#10B98A' : '#FBBF24';
      const smileFill = isSmileLocked
        ? 'rgba(16, 185, 138, 0.18)'
        : 'rgba(251, 191, 36, 0.16)';
      drawLabeledBox(
        overlayCtx,
        smileBox,
        smileColor,
        smileFill,
        isSmileLocked ? 'Smile Locked' : 'Smile'
      );
    }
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
    const minPropWidth = Math.max(spec.smile.minSize, Math.round(faceRect.width * 0.24));
    const aspectRatio = candidate.width / Math.max(1, candidate.height);
    if (candidate.width < minPropWidth || aspectRatio < 1.25) {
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
      // Allow up to 2 missed face frames (~250ms) before resetting smile progress
      if (consecutiveFaceMisses >= 3) {
        smileHoldElapsedMs = 0;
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
        if (consecutiveSmileMisses >= 2) {
          // 2+ consecutive negative frames reset hold so intermittent detections cannot accumulate
          smileHoldElapsedMs = 0;
        } else {
          const dt = typeof elapsedDtMs === 'number' ? elapsedDtMs : spec.detectionIntervalMs || 120;
          const decayMs = Math.max(spec.smileHoldDecayMs || 0, dt);
          smileHoldElapsedMs = Math.max(0, smileHoldElapsedMs - decayMs);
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
      const dt = typeof elapsedDtMs === 'number' ? elapsedDtMs : spec.detectionIntervalMs || 120;
      smileHoldElapsedMs = Math.min(spec.smileHoldMs, smileHoldElapsedMs + dt);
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
      });
    }
  }

  /* ------------------------------------------------------------------------
     5. REAL-TIME FRAME PROCESSING PIPELINE
     ------------------------------------------------------------------------ */

  function processFrame() {
    if (typeof document !== 'undefined' && document.hidden) return;
    const cascades = window.SmileCaptureCascades;
    if (!cascades || !cascades.areClassifiersReady()) return;
    if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
      return;
    }

    const cv = cascades.getCV();
    const { faceClassifier, smileClassifier } = cascades.getClassifiers();
    if (!cv || !faceClassifier || !smileClassifier) return;

    const spec = getSpec();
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

    let bestFace = null;
    let mouthRoi = null;
    let canonRoi = null;
    let bestSmile = null;
    let isFaceWellPositioned = false;
    let facePositionStatus = 'None';
    let rawSmileCount = 0;
    let validSmileCount = 0;

    try {
      facesVec = new cv.RectVector();
      const faceMinSize = new cv.Size(spec.face.minSize, spec.face.minSize);
      const faceMaxSize = new cv.Size(0, 0);

      // 4. Face detection on equalized 480px grayscale frame; fall back to raw
      //    grayMat when bright walls/backlighting wash out equalized face contrast.
      faceClassifier.detectMultiScale(
        eqMat,
        facesVec,
        spec.face.scaleFactor,
        spec.face.minNeighbors,
        0,
        faceMinSize,
        faceMaxSize
      );
      if (facesVec.size() === 0 && spec.histogramEqualization) {
        faceClassifier.detectMultiScale(
          grayMat,
          facesVec,
          spec.face.scaleFactor,
          spec.face.minNeighbors,
          0,
          faceMinSize,
          faceMaxSize
        );
      }

      let maxArea = 0;
      for (let i = 0; i < facesVec.size(); i += 1) {
        const candidate = facesVec.get(i);
        const area = candidate.width * candidate.height;
        if (area > maxArea) {
          maxArea = area;
          bestFace = {
            x: candidate.x,
            y: candidate.y,
            width: candidate.width,
            height: candidate.height,
          };
        }
      }

      facePositionStatus = evaluateFacePosition(bestFace, procW, procH, spec);
      isFaceWellPositioned = facePositionStatus === 'Centered';

      // 5. Canonical-size mouth ROI cropped from full-resolution raw <video>
      //    Run whenever a face >= minSize is found (even off-center) so debug
      //    readouts stay live while positioning; counter remains gated below.
      if (bestFace && bestFace.width >= spec.face.minSize && roiCtx) {
        const roiX = Math.max(0, bestFace.x);
        const halfH = Math.floor(bestFace.height * 0.5);
        const roiY = Math.max(0, bestFace.y + halfH);
        const roiW = Math.min(bestFace.width, procW - roiX);
        const roiH = Math.min(bestFace.height - halfH, procH - roiY);

        const smileMinW = spec.smile.minSize;
        const smileMinH = spec.smile.minHeight ?? spec.smile.minSize;

        if (roiW > 0 && roiH > 0) {
          const k = videoW / procW;
          const canonW = spec.smileRoiCanonicalWidth || 240;
          const canonH = Math.max(1, Math.round(canonW * (roiH / roiW)));

          if (canonW >= smileMinW && canonH >= smileMinH) {
            mouthRoi = { x: roiX, y: roiY, width: roiW, height: roiH };
            canonRoi = { width: canonW, height: canonH };

            if (roiCanvas.width !== canonW || roiCanvas.height !== canonH) {
              roiCanvas.width = canonW;
              roiCanvas.height = canonH;
            }
            roiCtx.imageSmoothingEnabled = true;
            roiCtx.imageSmoothingQuality = 'high';
            roiCtx.drawImage(
              videoEl,
              roiX * k,
              roiY * k,
              roiW * k,
              roiH * k,
              0,
              0,
              canonW,
              canonH
            );

            const roiImageData = roiCtx.getImageData(0, 0, canonW, canonH);
            ensureCanonMats(cv, canonW, canonH);
            canonSrcMat.data.set(roiImageData.data);
            cv.cvtColor(canonSrcMat, canonGrayMat, cv.COLOR_RGBA2GRAY);
            // Only equalize canonical ROI in dimmer lighting (< 110 brightness); in bright
            // indoor light, raw grayscale prevents stretching neutral mustache/lip shadows.
            if (spec.smileRoiLocalEqualize && meanBrightness < 110) {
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

            rawSmileCount = smilesVec.size();
            const scaleBackX = roiW / canonW;
            const scaleBackY = roiH / canonH;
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
                bestSmile = {
                  x: roiX + smileCandidate.x * scaleBackX,
                  y: roiY + smileCandidate.y * scaleBackY,
                  width: smileCandidate.width * scaleBackX,
                  height: smileCandidate.height * scaleBackY,
                };
              }
            }
          }
        }
      }
    } finally {
      // Strictly delete temporary RectVector objects every frame (Mats are reused & freed on stop)
      if (smilesVec && typeof smilesVec.delete === 'function') smilesVec.delete();
      if (facesVec && typeof facesVec.delete === 'function') facesVec.delete();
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
    renderDetections(bestFace, mouthRoi, bestSmile, isFaceWellPositioned, procW, procH, videoW, videoH);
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
    });
  }

  function scheduleNextTick(token) {
    if (!isRunning || token !== loopToken) return;

    const intervalMs = getSpec().detectionIntervalMs;
    loopTimerId = window.setTimeout(() => {
      if (!isRunning || token !== loopToken) return;
      try {
        processFrame();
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
    const token = ++loopToken;
    smileFrameCount = 0;
    smileHoldElapsedMs = 0;
    consecutiveFaceMisses = 0;
    consecutiveSmileMisses = 0;
    lastTickTimeMs = 0;
    isSmileLocked = false;
    emitStateUpdate(DETECTION_STATES.CAMERA_READY);
    scheduleNextTick(token);
  }

  function stopDetection() {
    isRunning = false;
    loopToken += 1;

    if (loopTimerId !== null) {
      window.clearTimeout(loopTimerId);
      loopTimerId = null;
    }

    smileFrameCount = 0;
    smileHoldElapsedMs = 0;
    consecutiveFaceMisses = 0;
    consecutiveSmileMisses = 0;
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
      consecutiveFaceMisses = 0;
      consecutiveSmileMisses = 0;
      isSmileLocked = false;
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
      isFaceWithinCenter: (faceRect, procW, procH) =>
        isFaceWithinCenter(faceRect, procW, procH, getSpec()),
      isValidSmileCandidate: (candidate, roiW, roiH, faceRect) =>
        isValidSmileCandidate(candidate, roiW, roiH, faceRect, getSpec()),
      evaluateLighting: (meanBrightness) => evaluateLighting(meanBrightness, getSpec()),
      resetStability: () => {
        smileFrameCount = 0;
        smileHoldElapsedMs = 0;
        consecutiveFaceMisses = 0;
        consecutiveSmileMisses = 0;
        isSmileLocked = false;
      },
    },
  };

  Object.defineProperty(window.SmileCaptureDetection, 'DETECTION_CONFIG', {
    get: getSpec,
    enumerable: true,
  });
})();
