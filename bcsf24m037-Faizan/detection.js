/**
 * Smile Capture — Stage 4: Real-Time Face and Smile Detection
 *
 * Uses the OpenCV.js runtime and Haar Cascade classifiers initialized in Stage 3
 * to run a controlled frame-processing pipeline on the live webcam stream:
 *   1. Downscale frame to DETECTION_CONFIG.frameResize (480px width).
 *   2. Convert to grayscale and apply histogram equalization.
 *   3. Detect the primary face with haarcascade_frontalface_default.xml.
 *   4. Crop the lower-half mouth ROI and detect smiles with haarcascade_smile.xml.
 *   5. Apply consecutive-frame temporal stability (6 frames + decay 1).
 *   6. Draw aligned face & smile rectangles on a separate overlay <canvas>
 *      accounting for object-fit: cover and mirrored selfie preview.
 *
 * Stage 4 scope only: No photo capture, saving, gallery, or download logic.
 */

(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     1. v1.0 DETECTION CONFIGURATION (Editable Baseline Parameters)
     ------------------------------------------------------------------------ */
  const DETECTION_CONFIG = {
    frameResize: 480,
    histogramEqualization: true,
    lowLightThreshold: 45, // Reserved for lighting analysis

    face: {
      scaleFactor: 1.15,
      minNeighbors: 5,
      minSize: 100,
    },

    smile: {
      // Tuned from initial 1.70/22 so 36x18 smile cascade still detects at typical webcam distances
      scaleFactor: 1.30,
      minNeighbors: 18,
      minSize: 25,
    },

    consecutiveSmileFrames: 6,
    frameDecay: 1,
    captureCooldown: 3000, // Reserved for Stage 5 automatic capture
  };

  // Controlled processing rate (~8.3 FPS) to balance responsiveness and CPU load
  const DETECTION_INTERVAL_MS = 120;

  // Stage 4 Detection States
  const DETECTION_STATES = {
    IDLE: 'IDLE',
    CAMERA_READY: 'CAMERA_READY',
    FACE_DETECTED: 'FACE_DETECTED',
    SMILE_DETECTED: 'SMILE_DETECTED',
    SMILE_LOCKED: 'SMILE_LOCKED',
  };

  /* ------------------------------------------------------------------------
     2. INTERNAL STATE & PERSISTENT BUFFER REUSE
     ------------------------------------------------------------------------ */
  let videoEl = null;
  let previewEl = null;
  let overlayCanvasEl = null;
  let overlayCtx = null;

  // Offscreen canvas for extracting resized video frames into OpenCV
  const processCanvas = document.createElement('canvas');
  const processCtx = processCanvas.getContext('2d', { willReadFrequently: true });

  // Reusable OpenCV Mats to avoid allocating new frame buffers every tick
  let srcMat = null;
  let grayMat = null;
  let eqMat = null;
  let allocatedWidth = 0;
  let allocatedHeight = 0;

  let isRunning = false;
  let loopTimerId = null;
  let loopToken = 0;

  let smileFrameCount = 0;
  let isSmileLocked = false;
  let currentDetectionState = DETECTION_STATES.IDLE;
  let isMirroredPreview = true;
  let onStateChangeCallback = null;
  let overlayHasContent = false;

  /* ------------------------------------------------------------------------
     3. OPENCV MEMORY MANAGEMENT
     ------------------------------------------------------------------------ */

  /**
   * Releases persistent reusable Mat buffers when detection stops or size changes.
   */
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
  }

  /**
   * Ensures persistent Mat buffers match the current processing frame dimensions.
   */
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

  /* ------------------------------------------------------------------------
     4. OVERLAY VISUALIZATION (Mirrored & Responsive object-fit: cover math)
     ------------------------------------------------------------------------ */

  /**
   * Clears the overlay canvas so stale bounding boxes never linger.
   */
  function clearOverlay() {
    if (!overlayCanvasEl || !overlayCtx || !overlayHasContent) return;
    overlayCtx.clearRect(0, 0, overlayCanvasEl.width, overlayCanvasEl.height);
    overlayHasContent = false;
  }

  /**
   * Maps a rectangle from resized processing coordinates into displayed container
   * coordinates, matching CSS object-fit: cover and horizontal mirroring.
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

  /**
   * Draws a labeled detection bounding box onto the separate overlay canvas.
   */
  function drawLabeledBox(ctx, box, strokeColor, fillColor, label) {
    ctx.save();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = strokeColor;
    ctx.fillStyle = fillColor;

    // Rounded rectangle outline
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

    // Crisp pill badge above/inside top-left corner of box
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

  /**
   * Renders face and smile detection rectangles aligned with the live video preview.
   */
  function renderDetections(faceRect, smileRect, procW, procH, videoW, videoH) {
    if (!overlayCanvasEl || !overlayCtx || !previewEl) return;

    // Skip layout reads and canvas clears when there are no boxes to draw or erase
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

      const faceColor = isSmileLocked ? '#10B98A' : '#38BDF8';
      const faceFill = isSmileLocked
        ? 'rgba(16, 185, 138, 0.08)'
        : 'rgba(56, 189, 248, 0.06)';
      drawLabeledBox(overlayCtx, faceBox, faceColor, faceFill, 'Face');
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
        ? 'rgba(16, 185, 138, 0.16)'
        : 'rgba(251, 191, 36, 0.14)';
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
     5. TEMPORAL STABILITY STATE MACHINE
     ------------------------------------------------------------------------ */

  /**
   * Updates consecutive-frame smile counter and resolves one of the 5 Stage 4 states.
   * Uses frameDecay = 1 so brief 1-2 frame dips do not immediately break lock.
   */
  function updateTemporalStability(hasFace, hasSmile) {
    if (!hasFace) {
      smileFrameCount = 0;
      isSmileLocked = false;
      return DETECTION_STATES.CAMERA_READY;
    }

    if (hasSmile) {
      smileFrameCount = Math.min(
        smileFrameCount + 1,
        DETECTION_CONFIG.consecutiveSmileFrames
      );
      if (smileFrameCount >= DETECTION_CONFIG.consecutiveSmileFrames) {
        isSmileLocked = true;
        return DETECTION_STATES.SMILE_LOCKED;
      }
      return isSmileLocked
        ? DETECTION_STATES.SMILE_LOCKED
        : DETECTION_STATES.SMILE_DETECTED;
    }

    // Face detected without smile: decay frame counter by frameDecay (1)
    smileFrameCount = Math.max(0, smileFrameCount - DETECTION_CONFIG.frameDecay);

    if (smileFrameCount === 0) {
      isSmileLocked = false;
      return DETECTION_STATES.FACE_DETECTED;
    }

    // Preserve smile lock across temporary missed frames until consistently lost
    return isSmileLocked
      ? DETECTION_STATES.SMILE_LOCKED
      : DETECTION_STATES.SMILE_DETECTED;
  }

  function emitStateUpdate(state) {
    currentDetectionState = state;
    if (typeof onStateChangeCallback === 'function') {
      onStateChangeCallback({
        state,
        smileFrameCount,
        requiredFrames: DETECTION_CONFIG.consecutiveSmileFrames,
        isSmileLocked,
      });
    }
  }

  /* ------------------------------------------------------------------------
     6. REAL-TIME FRAME PROCESSING PIPELINE
     ------------------------------------------------------------------------ */

  /**
   * Runs one detection cycle on the current webcam frame using Stage 3 classifiers.
   */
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

    const videoW = videoEl.videoWidth;
    const videoH = videoEl.videoHeight;

    // Resize frame to configured inference width while preserving aspect ratio
    const procW = Math.min(DETECTION_CONFIG.frameResize, videoW);
    const procH = Math.max(1, Math.round(videoH * (procW / videoW)));

    if (processCanvas.width !== procW || processCanvas.height !== procH) {
      processCanvas.width = procW;
      processCanvas.height = procH;
    }

    processCtx.drawImage(videoEl, 0, 0, procW, procH);
    const imageData = processCtx.getImageData(0, 0, procW, procH);

    ensureMats(cv, procW, procH);
    srcMat.data.set(imageData.data);

    // Grayscale conversion + optional histogram equalization
    cv.cvtColor(srcMat, grayMat, cv.COLOR_RGBA2GRAY);
    if (DETECTION_CONFIG.histogramEqualization) {
      cv.equalizeHist(grayMat, eqMat);
    } else {
      grayMat.copyTo(eqMat);
    }

    let facesVec = null;
    let smilesVec = null;
    let mouthGrayRoi = null;
    let mouthEqMat = null;

    let bestFace = null;
    let bestSmile = null;

    try {
      facesVec = new cv.RectVector();
      const faceMinSize = new cv.Size(
        DETECTION_CONFIG.face.minSize,
        DETECTION_CONFIG.face.minSize
      );
      const faceMaxSize = new cv.Size(0, 0);

      // 1. Face detection on equalized grayscale frame
      faceClassifier.detectMultiScale(
        eqMat,
        facesVec,
        DETECTION_CONFIG.face.scaleFactor,
        DETECTION_CONFIG.face.minNeighbors,
        0,
        faceMinSize,
        faceMaxSize
      );

      // Select largest detected face region (w * h)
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

      // 2. Smile detection strictly inside lower-half mouth ROI when a face exists
      if (bestFace) {
        const roiX = Math.max(0, bestFace.x);
        const halfH = Math.floor(bestFace.height * 0.5);
        const roiY = Math.max(0, bestFace.y + halfH);
        const roiW = Math.min(bestFace.width, procW - roiX);
        const roiH = Math.min(bestFace.height - halfH, procH - roiY);

        // haarcascade_smile.xml native template is 36x18 (2:1 aspect ratio)
        const smileMinW = DETECTION_CONFIG.smile.minSize;
        const smileMinH = Math.max(18, Math.round(DETECTION_CONFIG.smile.minSize * 0.5));

        if (roiW >= smileMinW && roiH >= smileMinH) {
          const roiRect = new cv.Rect(roiX, roiY, roiW, roiH);
          // Equalize locally inside the mouth ROI so background brightness doesn't wash out mouth contrast
          mouthGrayRoi = grayMat.roi(roiRect);
          mouthEqMat = new cv.Mat();
          if (DETECTION_CONFIG.histogramEqualization) {
            cv.equalizeHist(mouthGrayRoi, mouthEqMat);
          } else {
            mouthGrayRoi.copyTo(mouthEqMat);
          }

          smilesVec = new cv.RectVector();
          const smileMinSize = new cv.Size(smileMinW, smileMinH);
          const smileMaxSize = new cv.Size(0, 0);

          smileClassifier.detectMultiScale(
            mouthEqMat,
            smilesVec,
            DETECTION_CONFIG.smile.scaleFactor,
            DETECTION_CONFIG.smile.minNeighbors,
            0,
            smileMinSize,
            smileMaxSize
          );

          // Pick largest smile detection inside the mouth ROI
          let maxSmileArea = 0;
          for (let j = 0; j < smilesVec.size(); j += 1) {
            const smileCandidate = smilesVec.get(j);
            const smileArea = smileCandidate.width * smileCandidate.height;
            if (smileArea > maxSmileArea) {
              maxSmileArea = smileArea;
              bestSmile = {
                x: roiX + smileCandidate.x,
                y: roiY + smileCandidate.y,
                width: smileCandidate.width,
                height: smileCandidate.height,
              };
            }
          }
        }
      }
    } finally {
      // Strictly free all temporary OpenCV C++/WASM embind objects every frame
      if (mouthEqMat && typeof mouthEqMat.delete === 'function') mouthEqMat.delete();
      if (mouthGrayRoi && typeof mouthGrayRoi.delete === 'function') mouthGrayRoi.delete();
      if (smilesVec && typeof smilesVec.delete === 'function') smilesVec.delete();
      if (facesVec && typeof facesVec.delete === 'function') facesVec.delete();
    }

    const nextState = updateTemporalStability(Boolean(bestFace), Boolean(bestSmile));
    renderDetections(bestFace, bestSmile, procW, procH, videoW, videoH);
    emitStateUpdate(nextState);
  }

  /**
   * Controlled detection loop guarded by loopToken to prevent duplicate loops.
   */
  function scheduleNextTick(token) {
    if (!isRunning || token !== loopToken) return;

    loopTimerId = window.setTimeout(() => {
      if (!isRunning || token !== loopToken) return;
      try {
        processFrame();
      } catch (err) {
        // Keep loop resilient if a transient frame read fails during camera switch
        console.warn('Detection frame skipped:', err);
      }
      scheduleNextTick(token);
    }, DETECTION_INTERVAL_MS);
  }

  /* ------------------------------------------------------------------------
     7. PUBLIC CONTROLLER API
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
    isSmileLocked = false;
    clearOverlay();
    releaseReusableMats();
    emitStateUpdate(DETECTION_STATES.IDLE);
  }

  function getState() {
    return {
      state: currentDetectionState,
      smileFrameCount,
      requiredFrames: DETECTION_CONFIG.consecutiveSmileFrames,
      isSmileLocked,
      isRunning,
    };
  }

  window.addEventListener('pagehide', stopDetection);
  window.addEventListener('beforeunload', stopDetection);

  window.SmileCaptureDetection = {
    DETECTION_CONFIG,
    DETECTION_STATES,
    configure,
    setMirrored,
    startDetection,
    stopDetection,
    getState,
    // Exposed for unit testing temporal stability and coordinate alignment
    _internal: {
      updateTemporalStability,
      mapRectToOverlay,
      resetStability: () => {
        smileFrameCount = 0;
        isSmileLocked = false;
      },
    },
  };
})();
