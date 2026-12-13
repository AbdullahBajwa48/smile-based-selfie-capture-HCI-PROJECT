/* ==========================================================================
   SPEC SHEET CONSTANTS
   Single source of truth for all detection, lighting, centering, and capture
   thresholds. Sync this block when spec_sheet_vFinal.md is finalized.
   ========================================================================== */
window.SPEC_SHEET = {
  frameResize: 256,
  histogramEqualization: true,
  lowLightThreshold: 45,
  highLightThreshold: 220,

  face: {
    scaleFactor: 1.10,
    minNeighbors: 4,
    minSize: 36,
  },

  faceCenterToleranceX: 0.35,
  faceCenterToleranceY: 0.35,
  minCenteredFaceSize: 36,

  smile: {
    scaleFactor: 1.25,
    minNeighbors: 15,
    minSize: 28,
    minHeight: 14,
  },

  // Parallel Web Workers: 256px YuNet tracker + asynchronous MobileFaceNet FER
  useWorker: true,
  useFastYunetHybrid: false,
  useAiExpressionModel: true,
  yunetScoreThreshold: 0.72,
  yunetNmsThreshold: 0.30,
  yunetTopK: 5000,
  // --- Smile decision (happy evidence + mouth geometry vs the person's own neutral face) ---
  minHappyProb: 0.70,            // start 3s capture timer once smile confidence reaches ~70%
  maxSurprisedProb: 0.30,        // open-mouth surprise rejection
  maxNegativeProb: 0.25,
  smileWidthGain: 1.12,          // mouth must be >=12% wider than the resting face ...
  smileCornerLift: 0.10,         // ... or corners lifted >=10% toward the nose
  baselineMinSamples: 8,         // tracker frames needed before a smile can be accepted
  baselineRiseRate: 0.004,       // how slowly the resting baseline drifts up (per frame)
  baselineFallRate: 0.3,         // how fast it snaps down to a narrower resting mouth
  smileHysteresis: 0.08,         // looser limits once a smile is already accepted
  smileMissResetCount: 5,        // consecutive non-smile frames before hold timer resets
  debugSmile: false,             // true = log per-frame smile values to the console for tuning
  mouthWidthMin: 0.28,
  emaAlpha: 0.55,

  smileRoiCanonicalWidth: 240,
  smileRoiLocalEqualize: true,
  smileHoldMs: 3000,
  smileHoldDecayMs: 90,
  consecutiveSmileFrames: 6,
  frameDecay: 1,
  captureCooldown: 3000,
  detectionIntervalMs: 45,
  SAVE_MIRRORED: false,
};

/**
 * Smile Capture — Main Application Controller
 *
 * Coordinates:
 *  - Webcam access via getUserMedia() into hidden raw <video>
 *  - Mirrored live <canvas> preview rendering via requestAnimationFrame
 *  - OpenCV.js & Haar Cascade XML initialization status reporting
 *  - Real-time lighting cues, centering checks, and exact status pills
 *  - Photo capture, shutter sound + mute toggle, gallery, and offline SW
 */

(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     1. DOM REFERENCES
     ------------------------------------------------------------------------ */
  const videoEl = document.getElementById('camera-video');
  const previewCanvasEl = document.getElementById('preview-canvas');
  const previewCtx = previewCanvasEl ? previewCanvasEl.getContext('2d') : null;
  const previewContainerEl = document.getElementById('camera-preview');
  const overlayCanvasEl = document.getElementById('detection-overlay');
  const capturedPreviewImgEl = document.getElementById('captured-preview-img');
  const shutterFlashEl = document.getElementById('shutter-flash');
  const smileProgressRingEl = document.getElementById('smile-progress-ring');
  const faceGuideCircleEl = document.getElementById('face-guide-circle');
  const savedPhotoBannerEl = document.getElementById('saved-photo-banner');
  const savedPhotoLabelEl = document.getElementById('saved-photo-label');
  const photoNavControlsEl = document.getElementById('photo-nav-controls');
  const prevPhotoBtn = document.getElementById('prev-photo-btn');
  const nextPhotoBtn = document.getElementById('next-photo-btn');
  const backToCameraBtn = document.getElementById('back-to-camera-btn');

  const startBtn = document.getElementById('start-camera-btn');
  const startCameraLabelEl = document.getElementById('start-camera-label');
  const stopBtn = document.getElementById('stop-camera-btn');
  const switchBtn = document.getElementById('switch-camera-btn');

  const autoSmileCameraInput = document.getElementById('auto-smile-camera');
  const autoModeStateEl = document.getElementById('auto-mode-state');
  const shutterBtn = document.getElementById('shutter-btn');
  const muteSoundBtn = document.getElementById('mute-sound-btn');
  const muteSoundIconEl = document.getElementById('mute-sound-icon');
  const muteSoundLabelEl = document.getElementById('mute-sound-label');
  const retakeBtn = document.getElementById('retake-btn');
  const deleteSelectedBtn = document.getElementById('delete-selected-btn');
  const deleteSelectedLabelEl = document.getElementById('delete-selected-label');
  const downloadBtn = document.getElementById('download-btn');

  const gallerySectionEl = document.getElementById('gallery-section');
  const galleryStripEl = document.getElementById('gallery-strip');
  const galleryCountEl = document.getElementById('gallery-count');
  const gallerySelectBtn = document.getElementById('gallery-select-btn');
  const galleryBulkBarEl = document.getElementById('gallery-bulk-bar');
  const gallerySelectedCountEl = document.getElementById('gallery-selected-count');
  const gallerySelectAllBtn = document.getElementById('gallery-select-all-btn');
  const galleryDeleteSelectedBtn = document.getElementById('gallery-delete-selected-btn');

  const confirmDeleteModalEl = document.getElementById('confirm-delete-modal');
  const confirmDeleteTitleEl = document.getElementById('confirm-delete-title');
  const confirmDeleteDescEl = document.getElementById('confirm-delete-desc');
  const confirmDeleteCancelBtn = document.getElementById('confirm-delete-cancel-btn');
  const confirmDeleteOkBtn = document.getElementById('confirm-delete-ok-btn');

  const headerStatusDotEl = document.getElementById('header-status-dot');
  const headerStatusTextEl = document.getElementById('header-status-text');
  const srAnnouncerEl = document.getElementById('sr-announcer');

  const cvStatusLabelEl = document.getElementById('cv-status-label');
  const cvStatusTextEl = document.getElementById('cv-status-text');
  const cvProgressTrackEl = document.getElementById('cv-progress-track');
  const cvProgressFillEl = document.getElementById('cv-progress-fill');
  const retryEngineBtn = document.getElementById('retry-engine-btn');

  const previewStatusDotEl = document.getElementById('preview-status-dot');
  const previewCameraLabelEl = document.getElementById('preview-camera-label');
  const lightingBadgeEl = document.getElementById('lighting-badge');
  const lightingIconEl = document.getElementById('lighting-icon');
  const lightingTextEl = document.getElementById('lighting-text');
  const guideHintEl = document.getElementById('guide-hint');

  const previewStatusPillEl = document.getElementById('preview-status-pill');
  const previewStatusMessageEl = document.getElementById('preview-status-message');
  const smileScoreValueEl = document.getElementById('smile-score-value');
  const smileBarEls = document.querySelectorAll('#smile-bars .smile-bar');

  // Page 3 Result & Page 4/5 Gallery/Viewer DOM
  const viewResultEl = document.getElementById('view-result');
  const resultPhotoImgEl = document.getElementById('result-photo-img');
  const resultScoreValueEl = document.getElementById('result-score-value');
  const resultTitleEl = document.getElementById('result-title');
  const resultSubtitleEl = document.getElementById('result-subtitle');
  const resultDownloadBtn = document.getElementById('result-download-btn');
  const resultShareBtn = document.getElementById('result-share-btn');
  const resultFavoriteBtn = document.getElementById('result-favorite-btn');
  const resultRetakeBtn = document.getElementById('result-retake-btn');
  const resultDeleteBtn = document.getElementById('result-delete-btn');
  const resultDeleteLabelEl = document.getElementById('result-delete-label');

  const gallerySearchInputEl = document.getElementById('gallery-search-input');
  const galleryFilterSelectEl = document.getElementById('gallery-filter-select');
  const galleryPaginationEl = document.getElementById('gallery-pagination');

  const viewerModalEl = document.getElementById('photo-viewer-modal');
  const viewerCounterEl = document.getElementById('viewer-counter-text');
  const viewerImgEl = document.getElementById('viewer-img');
  const viewerPrevBtn = document.getElementById('viewer-prev-btn');
  const viewerNextBtn = document.getElementById('viewer-next-btn');
  const viewerFavBtn = document.getElementById('viewer-fav-btn');
  const viewerFavLabelEl = document.getElementById('viewer-fav-label');
  const viewerDeleteBtn = document.getElementById('viewer-delete-btn');
  const viewerDeleteLabelEl = document.getElementById('viewer-delete-label');
  const viewerDownloadBtn = document.getElementById('viewer-download-btn');
  const viewerShareBtn = document.getElementById('viewer-share-btn');
  const viewerFullscreenBtn = document.getElementById('viewer-fullscreen-btn');
  const viewerCloseBtn = document.getElementById('viewer-close-btn');

  /* ------------------------------------------------------------------------
     2. CAMERA & DETECTION STATE CONFIGURATION
     ------------------------------------------------------------------------ */
  const CAMERA_STATES = {
    OFF: 'off',
    REQUESTING: 'requesting',
    RUNNING: 'running',
    DENIED: 'denied',
    UNAVAILABLE: 'unavailable',
    ERROR: 'error',
  };

  const STATUS_UI_CONFIG = {
    [CAMERA_STATES.OFF]: {
      message: 'Click Start Camera to begin.',
      pillLabel: 'Idle',
      pillClass: 'state-pill--idle',
      dotClass: 'status-dot--muted',
      headerText: 'Camera Off · Local',
      previewLabel: 'Camera Off',
      guideHint: 'Start camera to begin',
      startLabel: 'Start Camera',
    },
    [CAMERA_STATES.REQUESTING]: {
      message: 'Allow camera access in your browser prompt.',
      pillLabel: 'Connecting',
      pillClass: 'state-pill--face-detected',
      dotClass: 'status-dot--amber',
      headerText: 'Requesting Access...',
      previewLabel: 'Requesting Camera...',
      guideHint: 'Allow camera access',
      startLabel: 'Connecting...',
    },
    [CAMERA_STATES.RUNNING]: {
      message: 'Center your face inside the circle and smile.',
      pillLabel: 'Center face',
      pillClass: 'state-pill--face-detected',
      dotClass: 'status-dot--green',
      headerText: 'Camera Active · Live',
      previewLabel: 'Camera Active',
      guideHint: 'Center face in circle',
      startLabel: 'Start Camera',
    },
    [CAMERA_STATES.DENIED]: {
      message: 'Camera permission blocked. Allow camera access in browser site settings, then try again.',
      pillLabel: 'Camera blocked',
      pillClass: 'state-pill--error',
      dotClass: 'status-dot--error',
      headerText: 'Permission Denied',
      previewLabel: 'Access Denied',
      guideHint: 'Allow camera in browser settings',
      startLabel: 'Try Again',
    },
    [CAMERA_STATES.UNAVAILABLE]: {
      message: 'No camera detected. Connect a webcam and click Try Again.',
      pillLabel: 'No camera',
      pillClass: 'state-pill--error',
      dotClass: 'status-dot--error',
      headerText: 'No Camera Detected',
      previewLabel: 'No Camera',
      guideHint: 'Connect a camera and try again',
      startLabel: 'Try Again',
    },
    [CAMERA_STATES.ERROR]: {
      message: 'Unable to open camera. Close other apps using the camera and try again.',
      pillLabel: 'Camera error',
      pillClass: 'state-pill--error',
      dotClass: 'status-dot--error',
      headerText: 'Camera Error',
      previewLabel: 'Camera Error',
      guideHint: 'Unable to start camera',
      startLabel: 'Try Again',
    },
  };

  const PILL_ICONS = {
    idle:
      '<svg class="pill-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
      '<circle cx="10" cy="10" r="7.5" stroke="currentColor" stroke-width="1.8"/>' +
      '<path d="M8.5 7.5V12.5M11.5 7.5V12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
      '</svg>',
    ready:
      '<svg class="pill-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
      '<path d="M4.5 7V5.5C4.5 4.95 4.95 4.5 5.5 4.5H7M13 4.5H14.5C15.05 4.5 15.5 4.95 15.5 5.5V7M15.5 13V14.5C15.5 15.05 15.05 15.5 14.5 15.5H13M7 15.5H5.5C4.95 15.5 4.5 15.05 4.5 14.5V13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
      '<circle cx="10" cy="10" r="2.2" fill="currentColor"/>' +
      '</svg>',
    smile:
      '<svg class="pill-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
      '<circle cx="10" cy="10" r="8" stroke="currentColor" stroke-width="1.8"/>' +
      '<circle cx="7.2" cy="8.2" r="1" fill="currentColor"/>' +
      '<circle cx="12.8" cy="8.2" r="1" fill="currentColor"/>' +
      '<path d="M6.8 11.8C7.6 13.3 8.8 14 10 14C11.2 14 12.4 13.3 13.2 11.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
      '</svg>',
    captured:
      '<svg class="pill-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
      '<circle cx="10" cy="10" r="8" stroke="currentColor" stroke-width="1.8"/>' +
      '<path d="M6.5 10.2L8.9 12.6L13.6 7.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg>',
    warning:
      '<svg class="pill-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
      '<circle cx="10" cy="10" r="4" stroke="currentColor" stroke-width="1.8"/>' +
      '<path d="M10 2.8V4.4M10 15.6V17.2M2.8 10H4.4M15.6 10H17.2M4.9 4.9L6 6M14 14L15.1 15.1M15.1 4.9L14 6M6 14L4.9 15.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
      '</svg>',
    error:
      '<svg class="pill-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
      '<path d="M10 3.5L17 16H3L10 3.5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>' +
      '<path d="M10 8.2V11.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
      '<circle cx="10" cy="13.8" r="0.9" fill="currentColor"/>' +
      '</svg>',
  };

  let activeStream = null;
  let currentFacingMode = 'user';
  let currentDeviceId = null;
  let videoDevices = [];
  let isRequestingCamera = false;
  let requestCounter = 0;
  let captureBannerUntil = 0;
  let captureBannerTimerId = null;
  let renderRafId = null;

  let lastRenderedStateKey = null;
  let lastProgressPct = null;
  let lastStabilityText = null;
  let lastAnnouncedText = '';
  let lastAnnouncedTime = 0;
  let latestSmileScore = 0;

  /* ------------------------------------------------------------------------
     3. MIRRORED <canvas> RENDER LOOP (FROM HIDDEN RAW <video>)
     ------------------------------------------------------------------------ */

  function clearPreviewCanvas() {
    if (!previewCanvasEl || !previewCtx) return;
    previewCtx.clearRect(0, 0, previewCanvasEl.width, previewCanvasEl.height);
  }

  /**
   * Renders the raw hidden <video> onto #preview-canvas using object-fit: cover
   * geometry and horizontal mirroring for the front-facing camera.
   */
  function drawPreviewFrame() {
    if (!previewCanvasEl || !previewCtx || !previewContainerEl || !videoEl) return;
    if (!activeStream || videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
      return;
    }

    const viewW = previewContainerEl.clientWidth;
    const viewH = previewContainerEl.clientHeight;
    if (viewW <= 0 || viewH <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(viewW * dpr);
    const targetH = Math.round(viewH * dpr);

    if (previewCanvasEl.width !== targetW || previewCanvasEl.height !== targetH) {
      previewCanvasEl.width = targetW;
      previewCanvasEl.height = targetH;
    }

    const videoAspect = videoEl.videoWidth / videoEl.videoHeight;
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

    const isFrontCamera = currentFacingMode !== 'environment';

    previewCtx.save();
    previewCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    previewCtx.clearRect(0, 0, viewW, viewH);

    if (isFrontCamera) {
      previewCtx.translate(viewW, 0);
      previewCtx.scale(-1, 1);
    }

    previewCtx.drawImage(videoEl, offsetX, offsetY, renderW, renderH);
    previewCtx.restore();
  }

  function startPreviewRenderLoop() {
    if (renderRafId !== null) return;

    const renderTick = () => {
      if (!activeStream) {
        renderRafId = null;
        return;
      }
      if (!document.hidden) {
        drawPreviewFrame();
      }
      renderRafId = window.requestAnimationFrame(renderTick);
    };

    renderRafId = window.requestAnimationFrame(renderTick);
  }

  function stopPreviewRenderLoop() {
    if (renderRafId !== null) {
      window.cancelAnimationFrame(renderRafId);
      renderRafId = null;
    }
    clearPreviewCanvas();
  }

  /* ------------------------------------------------------------------------
     4. UI SYNCHRONIZATION HELPERS
     ------------------------------------------------------------------------ */

  function announceToScreenReader(text, force = false) {
    if (!srAnnouncerEl || !text) return;
    const now = Date.now();
    if (!force && text === lastAnnouncedText && now - lastAnnouncedTime < 2500) {
      return;
    }
    if (!force && now - lastAnnouncedTime < 900) {
      return;
    }
    lastAnnouncedText = text;
    lastAnnouncedTime = now;
    srAnnouncerEl.textContent = '';
    window.requestAnimationFrame(() => {
      if (srAnnouncerEl) {
        srAnnouncerEl.textContent = text;
      }
    });
  }

  function updatePill(pillEl, pillClass, label, iconKey) {
    if (!pillEl) return;
    const key = `${pillClass}|${label}|${iconKey}`;
    if (pillEl.dataset.pillKey === key) return;
    pillEl.dataset.pillKey = key;
    pillEl.className = `state-pill ${pillClass}`;
    pillEl.innerHTML = `${PILL_ICONS[iconKey]}<span>${label}</span>`;
  }

  function updateStatusDot(dotEl, dotClass) {
    if (!dotEl) return;
    const nextClass = `status-dot ${dotClass}`;
    if (dotEl.className !== nextClass) {
      dotEl.className = nextClass;
    }
  }

  function updateFaceGuideVisual(mode) {
    if (!faceGuideCircleEl) return;
    faceGuideCircleEl.classList.toggle('face-guide-circle--centered', mode === 'centered');
    faceGuideCircleEl.classList.toggle('face-guide-circle--smiling', mode === 'smiling');
    faceGuideCircleEl.classList.toggle('face-guide-circle--warning', mode === 'warning');
  }

  function updateLightingBadge(isRunning, lightingStatus) {
    if (!lightingBadgeEl || !lightingTextEl) return;

    if (!isRunning) {
      lightingBadgeEl.className = 'lighting-badge lighting-badge--neutral';
      lightingTextEl.textContent = 'Light: Standby';
      if (lightingIconEl) {
        lightingIconEl.innerHTML =
          '<circle cx="10" cy="10" r="3.6" stroke="currentColor" stroke-width="1.6"/>' +
          '<path d="M10 2.5V4.2M10 15.8V17.5M2.5 10H4.2M15.8 10H17.5M4.7 4.7L5.9 5.9M14.1 14.1L15.3 15.3M15.3 4.7L14.1 5.9M5.9 14.1L4.7 15.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>';
      }
      return;
    }

    if (lightingStatus === 'too_dark') {
      lightingBadgeEl.className = 'lighting-badge lighting-badge--warning';
      lightingTextEl.textContent = 'Too dark';
      if (lightingIconEl) {
        lightingIconEl.innerHTML =
          '<path d="M13.8 12.6A5.5 5.5 0 0 1 7.4 6.2a5.5 5.5 0 1 0 6.4 6.4Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>';
      }
      return;
    }

    if (lightingStatus === 'too_bright') {
      lightingBadgeEl.className = 'lighting-badge lighting-badge--warning';
      lightingTextEl.textContent = 'Too bright';
      if (lightingIconEl) {
        lightingIconEl.innerHTML =
          '<path d="M10 3.5L17 16H3L10 3.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>' +
          '<path d="M10 8.2V11.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>';
      }
      return;
    }

    lightingBadgeEl.className = 'lighting-badge lighting-badge--good';
    lightingTextEl.textContent = 'Good light';
    if (lightingIconEl) {
      lightingIconEl.innerHTML =
        '<circle cx="10" cy="10" r="3.6" stroke="currentColor" stroke-width="1.6"/>' +
        '<path d="M10 2.5V4.2M10 15.8V17.5M2.5 10H4.2M15.8 10H17.5M4.7 4.7L5.9 5.9M14.1 14.1L15.3 15.3M15.3 4.7L14.1 5.9M5.9 14.1L4.7 15.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>';
    }
  }

  function updateSmileProgressUI(
    smileFrameCount,
    requiredFrames,
    showStability,
    smileHoldElapsedMs = 0,
    requiredHoldMs = window.SPEC_SHEET.smileHoldMs || 0,
    cooldownRemainingMs = 0
  ) {
    const inCooldown = cooldownRemainingMs > 0;
    const ringPct = inCooldown
      ? 0
      : requiredHoldMs > 0
        ? Math.min(100, Math.round((smileHoldElapsedMs / requiredHoldMs) * 100))
        : requiredFrames > 0
          ? Math.round((smileFrameCount / requiredFrames) * 100)
          : 0;

    if (lastProgressPct !== ringPct) {
      lastProgressPct = ringPct;
      document.documentElement.style.setProperty('--smile-progress', `${ringPct}%`);
      if (smileProgressRingEl) {
        smileProgressRingEl.style.setProperty('--smile-progress', `${ringPct}%`);
      }
    }

    if (showStability && window.SmileCaptureCascades?.areClassifiersReady()) {
      const autoOn = window.SmileCaptureGallery?.getState?.().autoSmileEnabled ?? true;
      let nextLabel = 'Smile progress';
      let nextText;
      let barPct = ringPct;

      if (inCooldown && autoOn) {
        const secsLeft = Math.ceil(cooldownRemainingMs / 1000);
        const totalCooldown = window.SPEC_SHEET.captureCooldown || 3000;
        barPct = Math.min(100, Math.round((cooldownRemainingMs / totalCooldown) * 100));
        nextLabel = 'Next capture cooldown';
        nextText = `Ready in ${secsLeft}s`;
      } else if (!autoOn) {
        nextText = 'Paused (Manual mode)';
      } else if (requiredHoldMs > 0) {
        nextText = `${(smileHoldElapsedMs / 1000).toFixed(1)}s / ${(requiredHoldMs / 1000).toFixed(1)}s`;
      } else {
        nextText = `${smileFrameCount} / ${requiredFrames} frames`;
      }

      const stabilityKey = `${nextLabel}|${nextText}|${barPct}`;
      if (lastStabilityText !== stabilityKey) {
        lastStabilityText = stabilityKey;
        if (cvStatusLabelEl) cvStatusLabelEl.textContent = nextLabel;
        if (cvStatusTextEl) cvStatusTextEl.textContent = nextText;
        if (cvProgressFillEl) cvProgressFillEl.style.width = `${barPct}%`;
        if (cvProgressTrackEl) {
          cvProgressTrackEl.setAttribute('aria-valuenow', String(barPct));
          cvProgressTrackEl.setAttribute('aria-valuetext', `${nextLabel}: ${nextText}`);
        }
      }
    }
  }

  function updateSmileScoreUI(scorePct) {
    const clamped = Math.max(0, Math.min(100, Math.round(scorePct)));
    latestSmileScore = clamped;
    if (smileScoreValueEl) {
      smileScoreValueEl.textContent = `${clamped}%`;
    }
    if (smileBarEls && smileBarEls.length > 0) {
      const litCount = Math.round((clamped / 100) * smileBarEls.length);
      smileBarEls.forEach((barEl, idx) => {
        const isLit = idx < litCount && clamped > 0;
        barEl.classList.toggle('is-lit', isLit);
        const h = isLit ? Math.round(7 + ((idx + 1) / smileBarEls.length) * 20) : 6;
        barEl.style.height = `${h}px`;
      });
    }
  }

  function computeLiveSmileScore(info, STATES) {
    if (!activeStream || info.state === STATES.IDLE) return 0;
    if (!info.faceDetected) return 0;

    const holdRatio =
      info.requiredHoldMs > 0
        ? Math.min(1, (info.smileHoldElapsedMs || 0) / info.requiredHoldMs)
        : info.requiredFrames > 0
          ? Math.min(1, (info.smileFrameCount || 0) / info.requiredFrames)
          : 0;

    let probScore = 0;
    if (typeof info.happyProb === 'number' || (typeof info.happyEma === 'number' && info.happyEma > 0)) {
      probScore = Math.round(Math.max(info.happyProb ?? 0, info.happyEma ?? 0) * 100);
    } else if (info.smileActiveInFrame) {
      probScore = Math.round(62 + holdRatio * 34);
    } else if (holdRatio > 0) {
      probScore = Math.round(35 + holdRatio * 55);
    }

    if (info.state === STATES.SMILE_LOCKED) {
      return Math.max(94, Math.min(99, probScore));
    }
    return Math.max(0, Math.min(99, probScore));
  }

  function updateMirrorAndLensUI(isRunning, lightingStatus) {
    const isFrontCamera = currentFacingMode !== 'environment';
    window.SmileCaptureDetection?.setMirrored(isFrontCamera);

    updateLightingBadge(isRunning, lightingStatus);

    if (!isRunning) return;

    const lensName = isFrontCamera ? 'Front Camera' : 'Rear Camera';
    if (previewCameraLabelEl) {
      previewCameraLabelEl.textContent = `${lensName} · Live`;
    }
  }

  function setCameraUIState(state, customHint) {
    lastRenderedStateKey = null;
    const config = STATUS_UI_CONFIG[state] || STATUS_UI_CONFIG[CAMERA_STATES.ERROR];
    const isRunning = state === CAMERA_STATES.RUNNING;
    const isRequesting = state === CAMERA_STATES.REQUESTING;

    const iconKey =
      config.pillClass === 'state-pill--error'
        ? 'error'
        : config.pillClass === 'state-pill--face-detected'
          ? 'ready'
          : 'idle';

    updateStatusDot(headerStatusDotEl, config.dotClass);
    if (headerStatusTextEl) headerStatusTextEl.textContent = config.headerText;

    updateStatusDot(previewStatusDotEl, config.dotClass);
    if (previewCameraLabelEl) previewCameraLabelEl.textContent = config.previewLabel;
    if (guideHintEl) guideHintEl.textContent = customHint || config.guideHint;

    updatePill(previewStatusPillEl, config.pillClass, config.pillLabel, iconKey);
    if (previewStatusMessageEl) previewStatusMessageEl.textContent = config.message;

    if (previewContainerEl) {
      previewContainerEl.classList.toggle('is-live', isRunning);
    }

    if (!isRunning) {
      updateFaceGuideVisual('idle');
    }

    if (startBtn) startBtn.disabled = isRunning || isRequesting;
    if (startCameraLabelEl) startCameraLabelEl.textContent = config.startLabel;
    if (stopBtn) stopBtn.disabled = !isRunning && !isRequesting;
    if (switchBtn) {
      const canSwitch = isRunning && videoDevices.length > 1;
      switchBtn.disabled = !canSwitch;
      switchBtn.title = canSwitch
        ? 'Switch between available cameras'
        : isRunning
          ? 'Only one camera detected'
          : 'Start the camera to switch lenses';
    }

    if (!isRunning) {
      updateSmileProgressUI(0, window.SPEC_SHEET.consecutiveSmileFrames, Boolean(activeStream));
      updateSmileScoreUI(0);
    }

    updateMirrorAndLensUI(isRunning);

    if (state !== CAMERA_STATES.OFF) {
      announceToScreenReader(config.message);
    }
  }

  /* ------------------------------------------------------------------------
     5. OPENCV & CASCADE INITIALIZATION UI UPDATES
     ------------------------------------------------------------------------ */

  function handleCascadeStatus(status) {
    const isFailed = status.step === 'failed';
    const isReady = status.step === 'ready';

    if (retryEngineBtn) {
      retryEngineBtn.hidden = !isFailed;
    }

    if (cvStatusLabelEl) {
      cvStatusLabelEl.textContent = isReady ? 'Smile progress' : 'Detection engine';
    }

    if (cvStatusTextEl) {
      const holdMs = window.SPEC_SHEET.smileHoldMs || 0;
      cvStatusTextEl.textContent = isReady
        ? holdMs > 0
          ? `Ready · 0.0s / ${(holdMs / 1000).toFixed(1)}s`
          : `Ready · 0 / ${window.SPEC_SHEET.consecutiveSmileFrames} frames`
        : isFailed
          ? 'Setup failed'
          : `${status.message} ${status.progress || 0}%`;
    }

    if (cvProgressFillEl) {
      cvProgressFillEl.style.width = isReady ? '0%' : `${status.progress || 0}%`;
    }

    if (cvProgressTrackEl) {
      const val = isReady ? 0 : status.progress || 0;
      cvProgressTrackEl.setAttribute('aria-valuenow', String(val));
      cvProgressTrackEl.setAttribute(
        'aria-valuetext',
        isReady ? 'Smile detection ready' : `${status.message} ${val} percent`
      );
    }

    if (isFailed) {
      const errorMsg = status.detail
        ? `Smile detection failed to load (${status.detail}). Click Retry Setup or use Take Photo manually.`
        : 'Smile detection failed to load. Click Retry Setup or use Take Photo manually.';
      if (previewStatusMessageEl) previewStatusMessageEl.textContent = errorMsg;
      announceToScreenReader(errorMsg, true);
    }

    if (isReady && activeStream) {
      window.SmileCaptureDetection?.startDetection();
    }
  }

  /* ------------------------------------------------------------------------
     6. DETECTION STATE & LIGHTING CUE UI UPDATES
     ------------------------------------------------------------------------ */

  function formatLightingCue(lightingStatus) {
    if (lightingStatus === 'too_dark') return 'Too dark — add more light';
    if (lightingStatus === 'too_bright') return 'Too bright — reduce glare';
    return 'Good light';
  }

  function handleDetectionStateChange(info) {
    const {
      state,
      smileFrameCount,
      requiredFrames,
      smileHoldElapsedMs = 0,
      requiredHoldMs = window.SPEC_SHEET.smileHoldMs || 0,
      cooldownRemainingMs = 0,
      lightingStatus = 'good',
      faceDetected = false,
      isFaceWellPositioned = false,
      smileFeedback = null,
    } = info;

    if (!activeStream && state !== 'IDLE') return;

    const STATES = window.SmileCaptureDetection?.DETECTION_STATES;
    if (!STATES) return;

    updateSmileProgressUI(
      smileFrameCount,
      requiredFrames,
      Boolean(activeStream),
      smileHoldElapsedMs,
      requiredHoldMs,
      cooldownRemainingMs
    );
    updateSmileScoreUI(computeLiveSmileScore(info, STATES));

    if (activeStream) {
      updateMirrorAndLensUI(true, lightingStatus);
    }

    window.SmileCaptureGallery?.handleDetectionUpdate(info);

    if (Date.now() < captureBannerUntil && state !== STATES.IDLE) {
      return;
    }

    const cooldownSec = cooldownRemainingMs > 0 ? Math.ceil(cooldownRemainingMs / 1000) : 0;
    const progressKey = requiredHoldMs > 0 ? Math.floor(smileHoldElapsedMs / 100) : smileFrameCount;
    const renderKey = `${state}|${lightingStatus}|${faceDetected}|${isFaceWellPositioned}|${cooldownSec}|${
      state === STATES.FACE_DETECTED ? smileFeedback || '' : ''
    }|${
      state === STATES.SMILE_DETECTED ? progressKey : ''
    }`;
    if (lastRenderedStateKey === renderKey) {
      return;
    }
    lastRenderedStateKey = renderKey;

    const lightingText = formatLightingCue(lightingStatus);
    const autoOn = window.SmileCaptureGallery?.getState?.().autoSmileEnabled ?? true;

    if (cooldownSec > 0 && autoOn && state !== STATES.IDLE) {
      updatePill(previewStatusPillEl, 'state-pill--idle', `Cooldown ${cooldownSec}s`, 'idle');
      updateFaceGuideVisual(isFaceWellPositioned ? 'centered' : 'idle');
      if (previewStatusMessageEl) {
        previewStatusMessageEl.textContent = `Photo saved · Next capture ready in ${cooldownSec}s...`;
      }
      return;
    }

    switch (state) {
      case STATES.IDLE:
        if (!activeStream && !isRequestingCamera) {
          setCameraUIState(CAMERA_STATES.OFF);
        }
        break;

      case STATES.CAMERA_READY:
        if (lightingStatus === 'too_dark' && !faceDetected) {
          updatePill(previewStatusPillEl, 'state-pill--warning', 'Too dark', 'warning');
          updateFaceGuideVisual('warning');
          if (previewStatusMessageEl) {
            previewStatusMessageEl.textContent = 'Too dark — add more light so your face is visible.';
          }
          announceToScreenReader('Too dark. Add more light.');
        } else if (lightingStatus === 'too_bright' && !faceDetected) {
          updatePill(previewStatusPillEl, 'state-pill--warning', 'Too bright', 'warning');
          updateFaceGuideVisual('warning');
          if (previewStatusMessageEl) {
            previewStatusMessageEl.textContent = 'Too bright — reduce direct glare behind or in front of you.';
          }
          announceToScreenReader('Too bright. Reduce glare.');
        } else {
          updatePill(previewStatusPillEl, 'state-pill--idle', 'Center face', 'ready');
          updateFaceGuideVisual('idle');
          const msg = faceDetected
            ? `${lightingText} · Move closer and center your face in the circle.`
            : `${lightingText} · Position your face inside the circle.`;
          if (previewStatusMessageEl) previewStatusMessageEl.textContent = msg;
          announceToScreenReader(faceDetected ? 'Move closer and center your face.' : 'Position your face in the circle.');
        }
        break;

      case STATES.FACE_DETECTED: {
        const pillClass =
          lightingStatus === 'good' ? 'state-pill--face-detected' : 'state-pill--warning';
        const iconKey = lightingStatus === 'good' ? 'ready' : 'warning';
        updatePill(previewStatusPillEl, pillClass, 'Face detected', iconKey);
        updateFaceGuideVisual(lightingStatus === 'good' ? 'centered' : 'warning');
        const msg =
          lightingStatus === 'good'
            ? autoOn
              ? smileFeedback
                ? `Good light · ${smileFeedback}`
                : 'Good light · Face centered. Smile naturally to capture.'
              : 'Face centered. Press Take Photo when ready.'
            : `${lightingText} · Face centered.`;
        if (previewStatusMessageEl) previewStatusMessageEl.textContent = msg;
        announceToScreenReader(autoOn ? 'Face centered. Smile to capture.' : 'Face centered.');
        break;
      }

      case STATES.SMILE_DETECTED: {
        const remainingSec =
          requiredHoldMs > 0
            ? Math.max(0, (requiredHoldMs - smileHoldElapsedMs) / 1000).toFixed(1)
            : null;
        updatePill(
          previewStatusPillEl,
          'state-pill--face-detected',
          autoOn && remainingSec !== null ? `Hold ${remainingSec}s` : 'Hold smile...',
          'smile'
        );
        updateFaceGuideVisual('smiling');
        const progressLabel =
          requiredHoldMs > 0
            ? `${(smileHoldElapsedMs / 1000).toFixed(1)}s / ${(requiredHoldMs / 1000).toFixed(1)}s`
            : `${smileFrameCount} / ${requiredFrames}`;
        const msg = autoOn
          ? remainingSec !== null
            ? `Smiling (${latestSmileScore}%) · Capturing in ${remainingSec}s...`
            : `Hold your smile... (${progressLabel})`
          : `Smile detected (${progressLabel}) · Auto-Smile is off`;
        if (previewStatusMessageEl) previewStatusMessageEl.textContent = msg;
        const isFirstProgressTick =
          requiredHoldMs > 0 ? smileHoldElapsedMs <= 200 : smileFrameCount === 1;
        if (isFirstProgressTick) {
          const srMsg =
            requiredHoldMs > 0
              ? `Smile detected. Hold steady for ${(requiredHoldMs / 1000).toFixed(1)} seconds.`
              : 'Smile detected. Hold steady.';
          announceToScreenReader(autoOn ? srMsg : 'Smile detected.');
        }
        break;
      }

      case STATES.SMILE_LOCKED:
        updatePill(previewStatusPillEl, 'state-pill--smile-locked', 'Smile locked', 'smile');
        updateFaceGuideVisual('smiling');
        if (previewStatusMessageEl) {
          previewStatusMessageEl.textContent = autoOn
            ? 'Smile locked · Capturing selfie!'
            : 'Smile locked · Press Take Photo or turn on Auto-Smile.';
        }
        break;

      default:
        break;
    }
  }

  /* ------------------------------------------------------------------------
     7. CAPTURE FEEDBACK, AUTO-SMILE SYNC & SHUTTER MUTE UI
     ------------------------------------------------------------------------ */

  function syncAutoSmileControls(enabled) {
    if (autoSmileCameraInput) autoSmileCameraInput.checked = enabled;
    if (autoModeStateEl) {
      autoModeStateEl.textContent = enabled ? 'On' : 'Off';
      autoModeStateEl.classList.toggle('control-toggle-state--off', !enabled);
    }
    lastStabilityText = null;
    if (activeStream) {
      const det = window.SmileCaptureDetection?.getState?.();
      if (det) {
        updateSmileProgressUI(
          det.smileFrameCount,
          det.requiredFrames,
          true,
          det.smileHoldElapsedMs,
          det.requiredHoldMs,
          det.cooldownRemainingMs
        );
      }
    }
  }

  function syncMuteUI(muted) {
    if (!muteSoundBtn) return;
    muteSoundBtn.setAttribute('aria-pressed', String(muted));
    muteSoundBtn.setAttribute('aria-label', muted ? 'Unmute shutter sound' : 'Mute shutter sound');
    muteSoundBtn.title = muted ? 'Shutter sound muted' : 'Shutter sound on';

    if (muteSoundLabelEl) {
      muteSoundLabelEl.textContent = muted ? 'Muted' : 'Sound On';
    }

    if (muteSoundIconEl) {
      muteSoundIconEl.innerHTML = muted
        ? '<path d="M3.5 8.2H6.5L10.5 4.8V15.2L6.5 11.8H3.5V8.2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M13.5 7.5L17.5 12.5M17.5 7.5L13.5 12.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>'
        : '<path d="M3.5 8.2H6.5L10.5 4.8V15.2L6.5 11.8H3.5V8.2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M13.5 7.2C14.4 8 14.9 9 14.9 10C14.9 11 14.4 12 13.5 12.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M15.6 5.2C17 6.5 17.7 8.2 17.7 10C17.7 11.8 17 13.5 15.6 14.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>';
    }
  }

  function showStatusNotice(pillClass, pillLabel, iconKey, message, durationMs = 0) {
    if (captureBannerTimerId !== null) {
      window.clearTimeout(captureBannerTimerId);
      captureBannerTimerId = null;
    }
    lastRenderedStateKey = null;

    updatePill(previewStatusPillEl, pillClass, pillLabel, iconKey);
    if (previewStatusMessageEl) previewStatusMessageEl.textContent = message;
    announceToScreenReader(message, true);

    if (durationMs > 0) {
      captureBannerUntil = Date.now() + durationMs;
      captureBannerTimerId = window.setTimeout(() => {
        captureBannerUntil = 0;
        captureBannerTimerId = null;
        if (!activeStream) {
          setCameraUIState(CAMERA_STATES.OFF);
        }
      }, durationMs);
    } else {
      captureBannerUntil = 0;
    }
  }

  function handleCaptureFeedback({ type, message }) {
    switch (type) {
      case 'captured':
        showStatusNotice('state-pill--captured', 'Captured!', 'captured', message, 2000);
        if (typeof switchStudioView === 'function') {
          switchStudioView('result');
        }
        break;
      case 'no-camera':
        showStatusNotice('state-pill--error', 'Camera off', 'error', message, 2200);
        break;
      case 'confirm-delete':
        showStatusNotice('state-pill--warning', 'Confirm delete', 'warning', message, 3000);
        break;
      case 'deleted':
        showStatusNotice('state-pill--idle', 'Deleted', 'idle', message, 2400);
        if (appShellEl?.dataset.activeView === 'result') {
          switchStudioView('gallery');
        }
        break;
      case 'favorite':
      case 'shared':
      case 'restored':
        announceToScreenReader(message, true);
        break;
      case 'downloaded':
        showStatusNotice('state-pill--captured', 'Downloaded', 'captured', message, 2000);
        break;
      case 'retake':
        showStatusNotice('state-pill--face-detected', 'Center face', 'ready', message, 1600);
        if (typeof switchStudioView === 'function') {
          switchStudioView('camera');
        }
        break;
      case 'navigated':
        announceToScreenReader(message, true);
        break;
      case 'empty-gallery':
      case 'no-selection':
      case 'error':
        showStatusNotice('state-pill--idle', 'Notice', 'idle', message, 1800);
        break;
      default:
        break;
    }
  }

  /* ------------------------------------------------------------------------
     8. WEBCAM STREAM MANAGEMENT (HIDDEN RAW <video> -> MIRRORED <canvas>)
     ------------------------------------------------------------------------ */

  function releaseActiveStream() {
    window.SmileCaptureDetection?.stopDetection();
    stopPreviewRenderLoop();
    lastRenderedStateKey = null;
    lastStabilityText = null;

    if (captureBannerTimerId !== null) {
      window.clearTimeout(captureBannerTimerId);
      captureBannerTimerId = null;
      captureBannerUntil = 0;
    }

    if (activeStream) {
      activeStream.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      activeStream = null;
    }

    if (videoEl) {
      videoEl.onloadedmetadata = null;
      if (videoEl.srcObject) {
        videoEl.srcObject = null;
      }
    }
  }

  async function refreshVideoDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) {
      videoDevices = [];
      return;
    }

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      videoDevices = devices.filter((device) => device.kind === 'videoinput');
    } catch {
      videoDevices = [];
    }
  }

  function handleCameraError(error) {
    const errorName = error?.name || '';

    switch (errorName) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        setCameraUIState(
          CAMERA_STATES.DENIED,
          'Permission blocked — allow camera in browser settings'
        );
        break;

      case 'NotFoundError':
      case 'DevicesNotFoundError':
        setCameraUIState(
          CAMERA_STATES.UNAVAILABLE,
          'No webcam found on this device'
        );
        break;

      case 'NotReadableError':
      case 'TrackStartError':
        setCameraUIState(
          CAMERA_STATES.ERROR,
          'Camera is in use by another application'
        );
        break;

      case 'OverconstrainedError':
      case 'ConstraintNotSatisfiedError':
        setCameraUIState(
          CAMERA_STATES.ERROR,
          'Selected camera mode is not supported'
        );
        break;

      default:
        setCameraUIState(
          CAMERA_STATES.ERROR,
          'Could not access camera — check browser permissions'
        );
        break;
    }
  }

  function buildVideoConstraints({ deviceId = null, facingMode = 'user', exactFacing = false } = {}) {
    if (deviceId) {
      return {
        video: {
          deviceId: { exact: deviceId },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      };
    }

    return {
      video: {
        facingMode: exactFacing ? { exact: facingMode } : { ideal: facingMode },
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
      audio: false,
    };
  }

  async function startCamera(options = {}) {
    if (isRequestingCamera) return;

    // Unlock Web Audio on first user gesture so auto-capture shutter sound works
    window.SmileCaptureGallery?.unlockAudio();

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraUIState(
        CAMERA_STATES.ERROR,
        'Use localhost or HTTPS in a modern browser'
      );
      return;
    }

    const { deviceId = null, facingMode = currentFacingMode, exactFacing = false } = options;

    isRequestingCamera = true;
    const thisRequestId = ++requestCounter;

    releaseActiveStream();
    setCameraUIState(CAMERA_STATES.REQUESTING);

    let stream = null;
    try {
      const constraints = buildVideoConstraints({ deviceId, facingMode, exactFacing });
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      if (
        (err?.name === 'OverconstrainedError' || err?.name === 'ConstraintNotSatisfiedError') &&
        !exactFacing &&
        !deviceId
      ) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } catch (fallbackErr) {
          isRequestingCamera = false;
          if (thisRequestId === requestCounter) {
            handleCameraError(fallbackErr);
          }
          return;
        }
      } else {
        isRequestingCamera = false;
        if (thisRequestId === requestCounter) {
          handleCameraError(err);
        }
        return;
      }
    }

    if (thisRequestId !== requestCounter) {
      stream.getTracks().forEach((track) => track.stop());
      isRequestingCamera = false;
      return;
    }

    activeStream = stream;
    const [videoTrack] = stream.getVideoTracks();

    if (videoTrack) {
      const settings = videoTrack.getSettings?.() || {};
      currentDeviceId = settings.deviceId || deviceId || null;

      if (settings.facingMode === 'environment' || settings.facingMode === 'user') {
        currentFacingMode = settings.facingMode;
      } else {
        currentFacingMode = facingMode;
      }

      videoTrack.onended = () => {
        if (activeStream === stream) {
          releaseActiveStream();
          setCameraUIState(CAMERA_STATES.OFF);
        }
      };
    }

    if (videoEl) {
      videoEl.onloadedmetadata = () => {
        if (activeStream === stream) {
          updateMirrorAndLensUI(true);
        }
      };
      videoEl.srcObject = stream;
      try {
        await videoEl.play();
      } catch {
        // Ignore play interruption if stream stops immediately
      }
    }

    await refreshVideoDevices();
    isRequestingCamera = false;
    setCameraUIState(CAMERA_STATES.RUNNING);
    startPreviewRenderLoop();

    if (window.SmileCaptureCascades?.areClassifiersReady()) {
      window.SmileCaptureDetection?.startDetection();
    }
  }

  function stopCamera() {
    requestCounter += 1;
    isRequestingCamera = false;
    releaseActiveStream();
    setCameraUIState(CAMERA_STATES.OFF);
  }

  async function switchCamera() {
    if (isRequestingCamera || !activeStream) return;

    await refreshVideoDevices();
    if (videoDevices.length < 2) {
      setCameraUIState(CAMERA_STATES.RUNNING);
      return;
    }

    const nextFacingMode = currentFacingMode === 'user' ? 'environment' : 'user';
    const currentIndex = videoDevices.findIndex((d) => d.deviceId === currentDeviceId);
    const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % videoDevices.length : 0;
    const nextDevice = videoDevices[nextIndex];

    const previousFacingMode = currentFacingMode;
    currentFacingMode = nextFacingMode;

    const label = (nextDevice?.label || '').toLowerCase();
    if (label.includes('back') || label.includes('rear') || label.includes('environment')) {
      currentFacingMode = 'environment';
    } else if (label.includes('front') || label.includes('user') || label.includes('facetime')) {
      currentFacingMode = 'user';
    }

    await startCamera({
      deviceId: nextDevice?.deviceId || null,
      facingMode: currentFacingMode,
      exactFacing: !nextDevice?.deviceId,
    });

    if (!activeStream) {
      currentFacingMode = previousFacingMode;
    }
  }

  /* ------------------------------------------------------------------------
     9. SERVICE WORKER REGISTRATION & INITIALIZATION
     ------------------------------------------------------------------------ */

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const { protocol, hostname } = window.location || {};
    const isSecure =
      protocol === 'https:' || hostname === 'localhost' || hostname === '127.0.0.1';
    if (!isSecure) return;

    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service worker registration failure should not disrupt foreground app
    });
  }

  if (window.SmileCaptureDetection) {
    window.SmileCaptureDetection.configure({
      video: videoEl,
      preview: previewContainerEl,
      overlayCanvas: overlayCanvasEl,
      onStateChange: handleDetectionStateChange,
    });
  }

  if (window.SmileCaptureGallery) {
    const initialAuto = autoSmileCameraInput ? autoSmileCameraInput.checked : true;

    syncAutoSmileControls(initialAuto);

    window.SmileCaptureGallery.configure({
      video: videoEl,
      preview: previewContainerEl,
      capturedPreviewImg: capturedPreviewImgEl,
      shutterFlash: shutterFlashEl,
      gallerySection: gallerySectionEl,
      galleryStrip: galleryStripEl,
      galleryCount: galleryCountEl,
      gallerySearchInput: gallerySearchInputEl,
      galleryFilterSelect: galleryFilterSelectEl,
      galleryPagination: galleryPaginationEl,
      gallerySelectBtn,
      galleryBulkBar: galleryBulkBarEl,
      gallerySelectedCount: gallerySelectedCountEl,
      gallerySelectAllBtn,
      galleryDeleteSelectedBtn,
      downloadBtn,
      deleteSelectedBtn,
      deleteSelectedLabel: deleteSelectedLabelEl,
      savedPhotoBanner: savedPhotoBannerEl,
      savedPhotoLabel: savedPhotoLabelEl,
      photoNavControls: photoNavControlsEl,
      prevPhotoBtn,
      nextPhotoBtn,
      retakeBtn,
      confirmDeleteModal: confirmDeleteModalEl,
      confirmDeleteTitle: confirmDeleteTitleEl,
      confirmDeleteDesc: confirmDeleteDescEl,
      confirmDeleteCancelBtn,
      confirmDeleteOkBtn,
      resultPhotoImg: resultPhotoImgEl,
      resultScoreValue: resultScoreValueEl,
      resultTitle: resultTitleEl,
      resultSubtitle: resultSubtitleEl,
      resultFavoriteBtn,
      resultDeleteBtn,
      resultDeleteLabel: resultDeleteLabelEl,
      viewerModal: viewerModalEl,
      viewerCounter: viewerCounterEl,
      viewerImg: viewerImgEl,
      viewerPrevBtn,
      viewerNextBtn,
      viewerFavBtn,
      viewerFavLabel: viewerFavLabelEl,
      viewerDeleteBtn,
      viewerDeleteLabel: viewerDeleteLabelEl,
      viewerFullscreenBtn,
      initialAutoSmile: initialAuto,
      isCameraLive: () => Boolean(activeStream),
      isCameraViewActive: () => (appShellEl?.dataset.activeView || 'home') === 'camera',
      isMirrored: () => currentFacingMode !== 'environment',
      getLatestSmileScore: () => latestSmileScore,
      startCamera: () => startCamera({ facingMode: currentFacingMode }),
      onCaptureFeedback: handleCaptureFeedback,
      onAutoModeChange: syncAutoSmileControls,
      onMuteChange: syncMuteUI,
    });
    syncMuteUI(window.SmileCaptureGallery.isMuted());
  }

  if (startBtn) {
    startBtn.addEventListener('click', () => {
      startCamera({ facingMode: currentFacingMode });
    });
  }

  if (stopBtn) {
    stopBtn.addEventListener('click', stopCamera);
  }

  if (switchBtn) {
    switchBtn.addEventListener('click', switchCamera);
  }

  if (shutterBtn) {
    shutterBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.capturePhoto('manual');
    });
  }

  if (muteSoundBtn) {
    muteSoundBtn.addEventListener('click', () => {
      const nextMuted = !window.SmileCaptureGallery?.isMuted();
      window.SmileCaptureGallery?.setMuted(nextMuted);
      announceToScreenReader(nextMuted ? 'Shutter sound muted.' : 'Shutter sound enabled.', true);
    });
  }

  if (retakeBtn) {
    retakeBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.retakePhoto();
    });
  }

  if (backToCameraBtn) {
    backToCameraBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.retakePhoto();
    });
  }

  if (prevPhotoBtn) {
    prevPhotoBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.selectPreviousCapture();
    });
  }

  if (nextPhotoBtn) {
    nextPhotoBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.selectNextCapture();
    });
  }

  if (resultDownloadBtn) {
    resultDownloadBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.downloadSelected();
    });
  }

  if (resultShareBtn) {
    resultShareBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.shareSelected();
    });
  }

  if (resultFavoriteBtn) {
    resultFavoriteBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.toggleFavorite();
    });
  }

  if (resultRetakeBtn) {
    resultRetakeBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.retakePhoto();
    });
  }

  if (resultDeleteBtn) {
    resultDeleteBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.requestDeleteSelected();
    });
  }

  if (viewerPrevBtn) {
    viewerPrevBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.selectPreviousCapture();
    });
  }

  if (viewerNextBtn) {
    viewerNextBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.selectNextCapture();
    });
  }

  if (viewerFavBtn) {
    viewerFavBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.toggleFavorite();
    });
  }

  if (viewerDownloadBtn) {
    viewerDownloadBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.downloadSelected();
    });
  }

  if (viewerShareBtn) {
    viewerShareBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.shareSelected();
    });
  }

  if (viewerDeleteBtn) {
    viewerDeleteBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.requestDeleteSelected();
    });
  }

  if (viewerFullscreenBtn) {
    viewerFullscreenBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.toggleViewerFullscreen();
    });
  }

  if (viewerCloseBtn) {
    viewerCloseBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.closePhotoViewer();
    });
  }

  document.addEventListener('keydown', (event) => {
    const galleryState = window.SmileCaptureGallery?.getState?.();
    if (galleryState?.pendingConfirmCount > 0) {
      if (event.key === 'Escape') {
        event.preventDefault();
        window.SmileCaptureGallery?.cancelDeleteDialog();
      }
      return;
    }
    if (!galleryState?.isViewerOpen && !galleryState?.isViewingSelectedPhoto) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      window.SmileCaptureGallery?.selectPreviousCapture();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      window.SmileCaptureGallery?.selectNextCapture();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      window.SmileCaptureGallery?.closePhotoViewer();
    }
  });

  if (gallerySelectBtn) {
    gallerySelectBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.toggleSelectMode();
    });
  }

  if (gallerySelectAllBtn) {
    gallerySelectAllBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.toggleSelectAllFiltered();
    });
  }

  if (galleryDeleteSelectedBtn) {
    galleryDeleteSelectedBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.requestDeleteSelected();
    });
  }

  if (confirmDeleteCancelBtn) {
    confirmDeleteCancelBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.cancelDeleteDialog();
    });
  }

  if (confirmDeleteOkBtn) {
    confirmDeleteOkBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.confirmDeletePending();
    });
  }

  if (confirmDeleteModalEl) {
    confirmDeleteModalEl.addEventListener('click', (event) => {
      if (event.target === confirmDeleteModalEl) {
        window.SmileCaptureGallery?.cancelDeleteDialog();
      }
    });
  }

  if (deleteSelectedBtn) {
    deleteSelectedBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.requestDeleteSelected();
    });
  }

  if (downloadBtn) {
    downloadBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.downloadSelected();
    });
  }

  if (autoSmileCameraInput) {
    autoSmileCameraInput.addEventListener('change', (event) => {
      const enabled = Boolean(event.target.checked);
      syncAutoSmileControls(enabled);
      window.SmileCaptureGallery?.setAutoSmileEnabled(enabled);
      announceToScreenReader(
        enabled
          ? 'Auto-Smile capture enabled.'
          : 'Auto-Smile capture paused. Use Take Photo to capture manually.',
        true
      );
    });
  }

  function initializeEngine() {
    if (!window.SmileCaptureCascades) return;
    if (retryEngineBtn) retryEngineBtn.hidden = true;
    window.SmileCaptureCascades.initialize(handleCascadeStatus).catch(() => {
      // Failure status and Retry button are already handled via handleCascadeStatus
    });
  }

  if (retryEngineBtn) {
    retryEngineBtn.addEventListener('click', initializeEngine);
  }

  if (navigator.mediaDevices?.addEventListener) {
    navigator.mediaDevices.addEventListener('devicechange', async () => {
      await refreshVideoDevices();
      if (activeStream && switchBtn) {
        switchBtn.disabled = videoDevices.length < 2;
      }
    });
  }

  window.addEventListener('pagehide', releaseActiveStream);
  window.addEventListener('beforeunload', releaseActiveStream);

  setCameraUIState(CAMERA_STATES.OFF);
  registerServiceWorker();
  initializeEngine();

  /* ------------------------------------------------------------------------
     10. STUDIO VIEW NAVIGATION, MOBILE DRAWER & SETTINGS SYNC
     ------------------------------------------------------------------------ */
  const appShellEl = document.getElementById('app-shell');
  const studioSidebarEl = document.getElementById('studio-sidebar');
  const sidebarBackdropEl = document.getElementById('sidebar-backdrop');
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const sidebarCloseBtn = document.getElementById('sidebar-close-btn');
  const viewHomeEl = document.getElementById('view-home');
  const viewCameraEl = document.getElementById('view-camera');
  const viewGalleryEl = document.getElementById('view-gallery');
  const viewSettingsEl = document.getElementById('view-settings');
  const heroHeadingEl = document.getElementById('hero-heading');
  const headerSubtitleEl = document.getElementById('header-subtitle');
  const headerGetStartedBtn = document.getElementById('header-get-started-btn');
  const sidebarGalleryBadgeEl = document.getElementById('sidebar-gallery-badge');
  const mobileGalleryBadgeEl = document.getElementById('mobile-gallery-badge');
  const cameraGalleryBadgeEl = document.getElementById('camera-gallery-badge');
  const cameraGalleryCountEl = document.getElementById('camera-gallery-count');
  const galleryCountSourceEl = document.getElementById('gallery-count');
  const navButtons = document.querySelectorAll('[data-view-target]');
  const promptAllowCameraBtn = document.getElementById('prompt-allow-camera-btn');
  const homeStartDetectingBtn = document.getElementById('home-start-detecting-btn');
  const settingsAutoCaptureInput = document.getElementById('settings-auto-capture');
  const settingsShutterSoundInput = document.getElementById('settings-shutter-sound');
  const settingsSaveMirroredInput = document.getElementById('settings-save-mirrored');
  const settingsSensitivityInput = document.getElementById('settings-sensitivity');
  const settingsSensitivityValueEl = document.getElementById('settings-sensitivity-value');
  const settingsTabBtns = document.querySelectorAll('[data-settings-tab]');
  const settingsPanes = {
    general: document.getElementById('settings-pane-general'),
    detection: document.getElementById('settings-pane-detection'),
    privacy: document.getElementById('settings-pane-privacy'),
    about: document.getElementById('settings-pane-about'),
  };
  const themeChoiceButtons = document.querySelectorAll('[data-theme-choice]');
  const camThemeToggleBtn = document.getElementById('cam-theme-toggle-btn');
  const camThemeIconEl = document.getElementById('cam-theme-icon');

  const PAGE_HEADERS = {
    home: {
      html: 'Detect Smiles with <span class="text-accent">AI Magic</span>',
      subtitle: 'Turn your photos into happy memories with our offline Smile Detection tool.',
      ctaText: 'Get Started',
      ctaTarget: 'camera',
    },
    camera: {
      html: 'Live <span class="text-accent">Camera Studio</span>',
      subtitle: 'Center your face and smile naturally—100% offline in your browser.',
      ctaText: 'Gallery',
      ctaTarget: 'gallery',
    },
    result: {
      html: 'Capture <span class="text-accent">Result</span>',
      subtitle: 'Review your captured photo and smile score.',
      ctaText: 'Gallery',
      ctaTarget: 'gallery',
    },
    gallery: {
      html: 'My <span class="text-accent">Gallery</span>',
      subtitle: 'Your captured smiles',
      ctaText: 'Camera Studio',
      ctaTarget: 'camera',
    },
    settings: {
      html: 'Studio <span class="text-accent">Settings</span>',
      subtitle: 'Customize auto-capture, detection sensitivity, audio, and theme.',
      ctaText: 'Start Detecting',
      ctaTarget: 'camera',
    },
  };

  const SIDEBAR_STORAGE_KEY = 'smileCapture.sidebarHidden';

  function isDesktopViewport() {
    return typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1025px)').matches;
  }

  function setSidebarHiddenDesktop(hidden) {
    const isHidden = Boolean(hidden);
    if (appShellEl) {
      appShellEl.classList.toggle('is-sidebar-hidden', isHidden);
    }
    try {
      window.localStorage?.setItem(SIDEBAR_STORAGE_KEY, isHidden ? '1' : '0');
    } catch {
      // Ignore storage errors in private browsing
    }
    if (mobileMenuBtn && isDesktopViewport()) {
      mobileMenuBtn.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
      mobileMenuBtn.setAttribute('aria-label', isHidden ? 'Show navigation sidebar' : 'Hide navigation sidebar');
      mobileMenuBtn.title = isHidden ? 'Show sidebar' : 'Hide sidebar';
    }
    if (activeStream) {
      window.requestAnimationFrame(() => drawPreviewFrame());
    }
  }

  function setMobileSidebarOpen(open) {
    const isOpen = Boolean(open);
    if (studioSidebarEl) {
      studioSidebarEl.classList.toggle('is-drawer-open', isOpen);
    }
    if (sidebarBackdropEl) {
      sidebarBackdropEl.hidden = !isOpen;
    }
    if (mobileMenuBtn && !isDesktopViewport()) {
      mobileMenuBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      mobileMenuBtn.setAttribute('aria-label', isOpen ? 'Close navigation sidebar' : 'Open navigation sidebar');
    }
  }

  function syncGalleryBadges() {
    const count = window.SmileCaptureGallery?.getState?.().count ?? 0;
    const label = String(count);
    if (sidebarGalleryBadgeEl) {
      sidebarGalleryBadgeEl.textContent = label;
      sidebarGalleryBadgeEl.hidden = count === 0;
    }
    if (mobileGalleryBadgeEl) {
      mobileGalleryBadgeEl.textContent = label;
      mobileGalleryBadgeEl.hidden = count === 0;
    }
    if (cameraGalleryBadgeEl) {
      cameraGalleryBadgeEl.textContent = label;
      cameraGalleryBadgeEl.hidden = count === 0;
    }
    if (cameraGalleryCountEl) {
      cameraGalleryCountEl.textContent = `${count} ${count === 1 ? 'photo' : 'photos'}`;
    }
  }

  function syncPhotoInspectionClass() {
    if (!viewCameraEl || !previewContainerEl) return;
    viewCameraEl.classList.toggle(
      'is-inspecting-photo',
      previewContainerEl.classList.contains('is-viewing-photo')
    );
  }

  function switchStudioView(targetView) {
    const view = ['home', 'camera', 'result', 'gallery', 'settings'].includes(targetView)
      ? targetView
      : 'home';

    if (appShellEl) {
      appShellEl.dataset.activeView = view;
    }

    if (viewHomeEl) viewHomeEl.hidden = view !== 'home';
    if (viewCameraEl) viewCameraEl.hidden = view !== 'camera';
    if (viewResultEl) viewResultEl.hidden = view !== 'result';
    if (viewGalleryEl) viewGalleryEl.hidden = view !== 'gallery';
    if (viewSettingsEl) viewSettingsEl.hidden = view !== 'settings';

    if (view !== 'gallery') {
      window.SmileCaptureGallery?.closePhotoViewer?.();
    }

    const headerInfo = PAGE_HEADERS[view] || PAGE_HEADERS.home;
    if (heroHeadingEl) heroHeadingEl.innerHTML = headerInfo.html;
    if (headerSubtitleEl) headerSubtitleEl.textContent = headerInfo.subtitle;
    if (headerGetStartedBtn) {
      headerGetStartedBtn.textContent = headerInfo.ctaText;
      headerGetStartedBtn.dataset.viewTarget = headerInfo.ctaTarget;
    }

    document.querySelectorAll('.nav-item[data-view-target]').forEach((btn) => {
      const isActive = btn.dataset.viewTarget === view;
      btn.classList.toggle('nav-item--active', isActive);
      btn.setAttribute('aria-current', isActive ? 'page' : 'false');
    });

    document.querySelectorAll('.top-nav-link[data-view-target]').forEach((btn) => {
      const isActive = btn.dataset.viewTarget === view;
      btn.classList.toggle('top-nav-link--active', isActive);
    });

    document.querySelectorAll('.mobile-nav-item[data-view-target]').forEach((btn) => {
      const isActive = btn.dataset.viewTarget === view;
      btn.classList.toggle('mobile-nav-item--active', isActive);
      btn.setAttribute('aria-current', isActive ? 'page' : 'false');
    });

    setMobileSidebarOpen(false);
    syncPhotoInspectionClass();

    if (view === 'camera' && activeStream) {
      window.requestAnimationFrame(() => drawPreviewFrame());
    }
  }

  navButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.viewTarget;
      switchStudioView(target);
      if (target === 'camera' && !activeStream && btn.id === 'header-get-started-btn') {
        startCamera({ facingMode: currentFacingMode });
      }
    });
  });

  if (mobileMenuBtn) {
    mobileMenuBtn.addEventListener('click', () => {
      if (isDesktopViewport()) {
        const currentlyHidden = appShellEl?.classList.contains('is-sidebar-hidden');
        setSidebarHiddenDesktop(!currentlyHidden);
      } else {
        const isOpen = studioSidebarEl?.classList.contains('is-drawer-open');
        setMobileSidebarOpen(!isOpen);
      }
    });
  }

  if (sidebarCloseBtn) {
    sidebarCloseBtn.addEventListener('click', () => {
      if (isDesktopViewport()) {
        setSidebarHiddenDesktop(true);
      } else {
        setMobileSidebarOpen(false);
      }
    });
  }

  try {
    if (window.localStorage?.getItem(SIDEBAR_STORAGE_KEY) === '1') {
      setSidebarHiddenDesktop(true);
    }
  } catch {
    // Ignore storage access errors
  }

  if (sidebarBackdropEl) {
    sidebarBackdropEl.addEventListener('click', () => setMobileSidebarOpen(false));
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && studioSidebarEl?.classList.contains('is-drawer-open')) {
      setMobileSidebarOpen(false);
    }
  });

  if (retakeBtn) {
    retakeBtn.addEventListener('click', () => {
      if (appShellEl?.dataset.activeView === 'gallery') {
        switchStudioView('camera');
      }
    });
  }

  if (backToCameraBtn) {
    backToCameraBtn.addEventListener('click', () => {
      switchStudioView('camera');
    });
  }

  if (typeof MutationObserver === 'function') {
    if (galleryCountSourceEl) {
      new MutationObserver(syncGalleryBadges).observe(galleryCountSourceEl, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
    if (previewContainerEl) {
      new MutationObserver(syncPhotoInspectionClass).observe(previewContainerEl, {
        attributes: true,
        attributeFilter: ['class'],
      });
    }
  }

  if (promptAllowCameraBtn) {
    promptAllowCameraBtn.addEventListener('click', () => {
      startCamera({ facingMode: currentFacingMode });
    });
  }

  if (homeStartDetectingBtn) {
    homeStartDetectingBtn.addEventListener('click', () => {
      switchStudioView('camera');
      if (!activeStream) {
        startCamera({ facingMode: currentFacingMode });
      }
    });
  }

  if (settingsAutoCaptureInput) {
    settingsAutoCaptureInput.checked = autoSmileCameraInput ? autoSmileCameraInput.checked : true;
    settingsAutoCaptureInput.addEventListener('change', (event) => {
      const enabled = Boolean(event.target.checked);
      syncAutoSmileControls(enabled);
      window.SmileCaptureGallery?.setAutoSmileEnabled(enabled);
    });
  }

  if (autoSmileCameraInput && settingsAutoCaptureInput) {
    autoSmileCameraInput.addEventListener('change', () => {
      settingsAutoCaptureInput.checked = autoSmileCameraInput.checked;
    });
  }

  if (settingsShutterSoundInput) {
    settingsShutterSoundInput.checked = !(window.SmileCaptureGallery?.isMuted?.() ?? false);
    settingsShutterSoundInput.addEventListener('change', (event) => {
      window.SmileCaptureGallery?.setMuted(!event.target.checked);
    });
  }

  if (muteSoundBtn && settingsShutterSoundInput) {
    muteSoundBtn.addEventListener('click', () => {
      settingsShutterSoundInput.checked = !(window.SmileCaptureGallery?.isMuted?.() ?? false);
    });
  }

  if (settingsSaveMirroredInput) {
    settingsSaveMirroredInput.checked = Boolean(window.SPEC_SHEET.SAVE_MIRRORED);
    settingsSaveMirroredInput.addEventListener('change', (event) => {
      window.SPEC_SHEET.SAVE_MIRRORED = Boolean(event.target.checked);
    });
  }

  function applySensitivityPercent(rawPct) {
    const pct = Math.max(20, Math.min(100, Number(rawPct) || 80));
    if (settingsSensitivityInput) settingsSensitivityInput.value = String(pct);
    if (settingsSensitivityValueEl) settingsSensitivityValueEl.textContent = `${pct}%`;

    // 80% default maps directly to minHappyProb=0.70 (starts 3s timer at ~70% smile)
    window.SPEC_SHEET.minHappyProb = Number((0.98 - (pct / 100) * 0.35).toFixed(2));
    window.SPEC_SHEET.mouthWidthMin = Number((0.32 - (pct / 100) * 0.05).toFixed(2));
    if (window.SPEC_SHEET.smile) {
      window.SPEC_SHEET.smile.minNeighbors = Math.max(8, Math.round(25 - (pct / 100) * 12.5));
    }

    try {
      window.localStorage?.setItem('smileCapture.sensitivity', String(pct));
    } catch {
      // Ignore storage errors
    }
  }

  if (settingsSensitivityInput) {
    let savedSens = 80;
    try {
      const stored = Number(window.localStorage?.getItem('smileCapture.sensitivity'));
      if (Number.isFinite(stored) && stored >= 20 && stored <= 100) {
        savedSens = stored;
      }
    } catch {
      // Ignore storage errors
    }
    applySensitivityPercent(savedSens);
    settingsSensitivityInput.addEventListener('input', (event) => {
      applySensitivityPercent(event.target.value);
    });
  }

  settingsTabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.settingsTab || 'general';
      settingsTabBtns.forEach((b) => {
        const active = b.dataset.settingsTab === tab;
        b.classList.toggle('settings-tab-btn--active', active);
        b.setAttribute('aria-selected', String(active));
      });
      Object.entries(settingsPanes).forEach(([key, paneEl]) => {
        if (paneEl) paneEl.hidden = key !== tab;
      });
    });
  });

  const THEME_STORAGE_KEY = 'smileCapture.themeMode';
  const systemDarkQuery =
    typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function applyThemeMode(mode) {
    const choice = ['light', 'dark', 'system'].includes(mode) ? mode : 'light';
    const resolvedTheme =
      choice === 'system' ? (systemDarkQuery?.matches ? 'dark' : 'light') : choice;
    const isDark = resolvedTheme === 'dark';
    document.documentElement.setAttribute('data-theme', resolvedTheme);
    themeChoiceButtons.forEach((b) => {
      b.classList.toggle('theme-chip--active', b.dataset.themeChoice === choice);
    });
    if (camThemeToggleBtn) {
      const nextLabel = isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode';
      camThemeToggleBtn.setAttribute('aria-pressed', String(isDark));
      camThemeToggleBtn.setAttribute('aria-label', nextLabel);
      camThemeToggleBtn.setAttribute('title', nextLabel);
    }
    if (camThemeIconEl) {
      camThemeIconEl.innerHTML = isDark
        ? '<path d="M15.8 12.2A6.3 6.3 0 0 1 7.8 4.2A6.5 6.5 0 1 0 15.8 12.2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>'
        : '<circle cx="10" cy="10" r="3.6" stroke="currentColor" stroke-width="1.7"/><path d="M10 2.5V4.2M10 15.8V17.5M2.5 10H4.2M15.8 10H17.5M4.7 4.7L5.9 5.9M14.1 14.1L15.3 15.3M15.3 4.7L14.1 5.9M5.9 14.1L4.7 15.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>';
    }
    try {
      window.localStorage?.setItem(THEME_STORAGE_KEY, choice);
    } catch {
      // Ignore storage errors
    }
  }

  let initialThemeMode = 'light';
  try {
    const storedTheme = window.localStorage?.getItem(THEME_STORAGE_KEY);
    if (['light', 'dark', 'system'].includes(storedTheme)) {
      initialThemeMode = storedTheme;
    }
  } catch {
    // Ignore storage errors
  }
  applyThemeMode(initialThemeMode);

  if (systemDarkQuery?.addEventListener) {
    systemDarkQuery.addEventListener('change', () => {
      try {
        if (window.localStorage?.getItem(THEME_STORAGE_KEY) === 'system') {
          applyThemeMode('system');
        }
      } catch {
        // Ignore storage errors
      }
    });
  }

  themeChoiceButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      applyThemeMode(btn.dataset.themeChoice);
    });
  });

  camThemeToggleBtn?.addEventListener('click', () => {
    const currentIsDark = document.documentElement.getAttribute('data-theme') === 'dark';
    applyThemeMode(currentIsDark ? 'light' : 'dark');
  });

  syncGalleryBadges();
  switchStudioView('home');
})();
