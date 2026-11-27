/**
 * Smile Capture — Main Application Controller (Stages 2, 3, 4 & 5 Integration)
 *
 * Coordinates:
 *  - Stage 2: Webcam access via getUserMedia(), Start/Stop/Switch camera,
 *             mirrored preview, and user-friendly camera error handling.
 *  - Stage 3: OpenCV.js & Haar Cascade XML initialization status reporting.
 *  - Stage 4: Real-time face & smile detection loop lifecycle and UI state updates.
 *  - Stage 5: Manual & auto-smile capture, Retake, View Gallery, Delete/Undo, and Download.
 */

(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     1. DOM REFERENCES
     ------------------------------------------------------------------------ */
  const videoEl = document.getElementById('camera-video');
  const previewContainerEl = document.getElementById('camera-preview');
  const overlayCanvasEl = document.getElementById('detection-overlay');
  const capturedPreviewImgEl = document.getElementById('captured-preview-img');
  const shutterFlashEl = document.getElementById('shutter-flash');
  const smileProgressRingEl = document.getElementById('smile-progress-ring');

  const startBtn = document.getElementById('start-camera-btn');
  const stopBtn = document.getElementById('stop-camera-btn');
  const switchBtn = document.getElementById('switch-camera-btn');

  const autoSmilePanelInput = document.getElementById('auto-smile-panel');
  const autoSmileCameraInput = document.getElementById('auto-smile-camera');
  const autoModeBadgeEl = document.getElementById('auto-mode-badge');
  const shutterBtn = document.getElementById('shutter-btn');
  const retakeBtn = document.getElementById('retake-btn');
  const viewGalleryBtn = document.getElementById('view-gallery-btn');
  const downloadBtn = document.getElementById('download-btn');

  const gallerySectionEl = document.getElementById('gallery-section');
  const galleryStripEl = document.getElementById('gallery-strip');
  const galleryCountEl = document.getElementById('gallery-count');
  const undoBtn = document.getElementById('undo-btn');

  // Existing status UI elements across header, left panel, preview, and controls
  const headerStatusDotEl = document.getElementById('header-status-dot');
  const headerStatusTextEl = document.getElementById('header-status-text');

  const overviewStatusPillEl = document.getElementById('overview-status-pill');
  const overviewStatusDescEl = document.getElementById('overview-status-desc');

  const cvStatusLabelEl = document.getElementById('cv-status-label');
  const cvStatusTextEl = document.getElementById('cv-status-text');
  const cvProgressTrackEl = document.getElementById('cv-progress-track');
  const cvProgressFillEl = document.getElementById('cv-progress-fill');
  const chipOpenCVEl = document.getElementById('chip-opencv');
  const chipFaceXmlEl = document.getElementById('chip-face-xml');
  const chipSmileXmlEl = document.getElementById('chip-smile-xml');

  const previewStatusDotEl = document.getElementById('preview-status-dot');
  const previewCameraLabelEl = document.getElementById('preview-camera-label');
  const previewSpecTagEl = document.getElementById('preview-spec-tag');
  const guideHintEl = document.getElementById('guide-hint');

  const previewStatusPillEl = document.getElementById('preview-status-pill');
  const previewStatusMessageEl = document.getElementById('preview-status-message');

  const cameraIndicatorTextEl = document.getElementById('camera-indicator-text');
  const stateItemIdleEl = document.getElementById('state-item-idle');
  const stateItemFaceEl = document.getElementById('state-item-face');
  const stateItemSmileEl = document.getElementById('state-item-smile');
  const stateItemCapturedEl = document.getElementById('state-item-captured');
  const stateItemErrorEl = document.getElementById('state-item-error');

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
      message: 'Camera is off.',
      pillLabel: 'Idle',
      pillClass: 'state-pill--idle',
      dotClass: 'status-dot--muted',
      headerText: 'Camera Off · Offline',
      previewLabel: 'Camera Off',
      specLabel: 'Standby',
      guideHint: 'Camera is off',
      indicatorText: 'Camera Off',
      activeListItem: 'idle',
    },
    [CAMERA_STATES.REQUESTING]: {
      message: 'Requesting camera access...',
      pillLabel: 'Connecting',
      pillClass: 'state-pill--face-detected',
      dotClass: 'status-dot--amber',
      headerText: 'Requesting Access...',
      previewLabel: 'Requesting Camera...',
      specLabel: 'Connecting',
      guideHint: 'Allow camera access',
      indicatorText: 'Connecting...',
      activeListItem: 'idle',
    },
    [CAMERA_STATES.RUNNING]: {
      message: 'Camera ready.',
      pillLabel: 'Camera ready',
      pillClass: 'state-pill--face-detected',
      dotClass: 'status-dot--green',
      headerText: 'Camera Ready · Live',
      previewLabel: 'Camera Active',
      specLabel: 'Live',
      guideHint: 'Center face in circle',
      indicatorText: 'Live',
      activeListItem: 'idle',
    },
    [CAMERA_STATES.DENIED]: {
      message: 'Camera permission denied.',
      pillLabel: 'Camera error',
      pillClass: 'state-pill--error',
      dotClass: 'status-dot--error',
      headerText: 'Permission Denied',
      previewLabel: 'Access Denied',
      specLabel: 'Blocked',
      guideHint: 'Allow camera in browser settings',
      indicatorText: 'Access Denied',
      activeListItem: 'error',
    },
    [CAMERA_STATES.UNAVAILABLE]: {
      message: 'No camera detected.',
      pillLabel: 'Camera error',
      pillClass: 'state-pill--error',
      dotClass: 'status-dot--error',
      headerText: 'No Camera Detected',
      previewLabel: 'No Camera',
      specLabel: 'Unavailable',
      guideHint: 'Connect a camera and try again',
      indicatorText: 'No Device',
      activeListItem: 'error',
    },
    [CAMERA_STATES.ERROR]: {
      message: 'Camera error.',
      pillLabel: 'Camera error',
      pillClass: 'state-pill--error',
      dotClass: 'status-dot--error',
      headerText: 'Camera Error',
      previewLabel: 'Camera Error',
      specLabel: 'Error',
      guideHint: 'Unable to start camera',
      indicatorText: 'Cam Error',
      activeListItem: 'error',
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
  let lastRenderedStateKey = null;
  let lastProgressPct = null;
  let lastStabilityText = null;

  /* ------------------------------------------------------------------------
     3. UI SYNCHRONIZATION HELPERS
     ------------------------------------------------------------------------ */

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

  function setActiveStateListItem(activeKey) {
    if (stateItemIdleEl) stateItemIdleEl.classList.toggle('state-item--active', activeKey === 'idle');
    if (stateItemFaceEl) stateItemFaceEl.classList.toggle('state-item--active', activeKey === 'face');
    if (stateItemSmileEl) stateItemSmileEl.classList.toggle('state-item--active', activeKey === 'smile');
    if (stateItemCapturedEl) {
      stateItemCapturedEl.classList.toggle('state-item--active', activeKey === 'captured');
    }
    if (stateItemErrorEl) stateItemErrorEl.classList.toggle('state-item--active', activeKey === 'error');
  }

  function updateSmileProgressUI(smileFrameCount, requiredFrames, showStability) {
    const pct = requiredFrames > 0 ? Math.round((smileFrameCount / requiredFrames) * 100) : 0;
    if (lastProgressPct !== pct) {
      lastProgressPct = pct;
      document.documentElement.style.setProperty('--smile-progress', `${pct}%`);
      if (smileProgressRingEl) {
        smileProgressRingEl.style.setProperty('--smile-progress', `${pct}%`);
      }
    }

    if (showStability && window.SmileCaptureCascades?.areClassifiersReady()) {
      const nextText = `${smileFrameCount} / ${requiredFrames} frames`;
      if (lastStabilityText !== nextText) {
        lastStabilityText = nextText;
        if (cvStatusLabelEl) cvStatusLabelEl.textContent = 'Smile stability';
        if (cvStatusTextEl) cvStatusTextEl.textContent = nextText;
        if (cvProgressFillEl) cvProgressFillEl.style.width = `${pct}%`;
        if (cvProgressTrackEl) cvProgressTrackEl.setAttribute('aria-valuenow', String(pct));
      }
    }
  }

  function updateMirrorAndLensUI(isRunning) {
    const isFrontCamera = currentFacingMode !== 'environment';

    if (videoEl) {
      videoEl.classList.toggle('camera-video--mirrored', isFrontCamera);
    }

    window.SmileCaptureDetection?.setMirrored(isFrontCamera);

    if (!isRunning) return;

    const lensName = isFrontCamera ? 'Front Lens' : 'Rear Lens';
    const mirrorLabel = isFrontCamera ? 'Mirrored' : 'Standard';

    if (previewCameraLabelEl) {
      previewCameraLabelEl.textContent = `Camera Ready · ${lensName}`;
    }

    if (previewSpecTagEl) {
      const settings = activeStream?.getVideoTracks()?.[0]?.getSettings?.();
      const resTag =
        settings?.width && settings?.height ? `${settings.width}×${settings.height}` : 'Live';
      previewSpecTagEl.textContent = `${resTag} · ${mirrorLabel}`;
    }

    if (cameraIndicatorTextEl) {
      cameraIndicatorTextEl.textContent = isFrontCamera ? 'Front Cam · Live' : 'Rear Cam · Live';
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

    updatePill(overviewStatusPillEl, config.pillClass, config.pillLabel, iconKey);
    if (overviewStatusDescEl) overviewStatusDescEl.textContent = config.message;

    updateStatusDot(previewStatusDotEl, config.dotClass);
    if (previewCameraLabelEl) previewCameraLabelEl.textContent = config.previewLabel;
    if (previewSpecTagEl) previewSpecTagEl.textContent = config.specLabel;
    if (guideHintEl) guideHintEl.textContent = customHint || config.guideHint;

    updatePill(previewStatusPillEl, config.pillClass, config.pillLabel, iconKey);
    if (previewStatusMessageEl) previewStatusMessageEl.textContent = config.message;

    if (cameraIndicatorTextEl) cameraIndicatorTextEl.textContent = config.indicatorText;

    if (previewContainerEl) {
      previewContainerEl.classList.toggle('is-live', isRunning);
    }

    setActiveStateListItem(config.activeListItem);

    if (startBtn) startBtn.disabled = isRunning || isRequesting;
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
      updateSmileProgressUI(0, 6, Boolean(activeStream));
    }

    updateMirrorAndLensUI(isRunning);
  }

  /* ------------------------------------------------------------------------
     4. STAGE 3 (OPENCV & CASCADE INITIALIZATION) UI UPDATES
     ------------------------------------------------------------------------ */

  function setChipState(chipEl, state) {
    if (!chipEl) return;
    chipEl.classList.toggle('cv-chip--ready', state === 'ready');
    chipEl.classList.toggle('cv-chip--error', state === 'error');
  }

  function handleCascadeStatus(status) {
    const isFailed = status.step === 'failed';
    const isReady = status.step === 'ready';

    if (cvStatusLabelEl) {
      cvStatusLabelEl.textContent = isReady ? 'Smile stability' : 'Detection engine';
    }

    if (cvStatusTextEl) {
      cvStatusTextEl.textContent = isReady ? 'Classifiers ready · 0 / 6' : status.message;
    }

    if (cvProgressFillEl) {
      cvProgressFillEl.style.width = isReady ? '0%' : `${status.progress || 0}%`;
    }

    if (cvProgressTrackEl) {
      cvProgressTrackEl.setAttribute('aria-valuenow', String(isReady ? 0 : status.progress || 0));
    }

    setChipState(chipOpenCVEl, status.opencvReady ? 'ready' : isFailed ? 'error' : 'pending');
    setChipState(
      chipFaceXmlEl,
      status.faceReady ? 'ready' : isFailed && status.opencvReady && !status.faceReady ? 'error' : 'pending'
    );
    setChipState(
      chipSmileXmlEl,
      status.smileReady
        ? 'ready'
        : isFailed && status.opencvReady && status.faceReady && !status.smileReady
          ? 'error'
          : 'pending'
    );

    if (isFailed && status.detail) {
      if (cvStatusTextEl) cvStatusTextEl.textContent = `${status.message} ${status.detail}`;
    }

    // If camera was already started while OpenCV was still loading, begin detection now
    if (isReady && activeStream) {
      window.SmileCaptureDetection?.startDetection();
    }
  }

  /* ------------------------------------------------------------------------
     5. STAGE 4 (DETECTION STATE) UI UPDATES
     ------------------------------------------------------------------------ */

  function handleDetectionStateChange(info) {
    const { state, smileFrameCount, requiredFrames } = info;
    if (!activeStream && state !== 'IDLE') return;

    const STATES = window.SmileCaptureDetection?.DETECTION_STATES;
    if (!STATES) return;

    updateSmileProgressUI(smileFrameCount, requiredFrames, Boolean(activeStream));

    // Forward detection updates to Stage 5 automatic smile capture manager
    window.SmileCaptureGallery?.handleDetectionUpdate(info);

    // Keep temporary capture confirmation banner visible briefly without halting detection
    if (Date.now() < captureBannerUntil && state !== STATES.IDLE) {
      return;
    }

    const renderKey = `${state}|${state === STATES.SMILE_DETECTED ? smileFrameCount : ''}`;
    if (lastRenderedStateKey === renderKey) {
      return;
    }
    lastRenderedStateKey = renderKey;

    switch (state) {
      case STATES.IDLE:
        // Only reset to Camera is off if stream is actually stopped
        if (!activeStream && !isRequestingCamera) {
          setCameraUIState(CAMERA_STATES.OFF);
        }
        break;

      case STATES.CAMERA_READY:
        updatePill(overviewStatusPillEl, 'state-pill--idle', 'Camera ready', 'ready');
        updatePill(previewStatusPillEl, 'state-pill--idle', 'Camera ready', 'ready');
        if (overviewStatusDescEl) overviewStatusDescEl.textContent = 'Camera ready · Awaiting face.';
        if (previewStatusMessageEl) previewStatusMessageEl.textContent = 'Camera ready · Awaiting face.';
        setActiveStateListItem('idle');
        break;

      case STATES.FACE_DETECTED:
        updatePill(overviewStatusPillEl, 'state-pill--face-detected', 'Face detected', 'ready');
        updatePill(previewStatusPillEl, 'state-pill--face-detected', 'Face detected', 'ready');
        if (overviewStatusDescEl) overviewStatusDescEl.textContent = 'Good lighting · Face centered.';
        if (previewStatusMessageEl) previewStatusMessageEl.textContent = 'Good lighting · Face centered.';
        setActiveStateListItem('face');
        break;

      case STATES.SMILE_DETECTED:
        updatePill(overviewStatusPillEl, 'state-pill--face-detected', 'Smile detected', 'smile');
        updatePill(previewStatusPillEl, 'state-pill--face-detected', 'Smile detected', 'smile');
        if (overviewStatusDescEl) {
          overviewStatusDescEl.textContent = `Hold smile · ${smileFrameCount} / ${requiredFrames} frames.`;
        }
        if (previewStatusMessageEl) {
          previewStatusMessageEl.textContent = `Hold smile · ${smileFrameCount} / ${requiredFrames} frames.`;
        }
        setActiveStateListItem('face');
        break;

      case STATES.SMILE_LOCKED:
        updatePill(overviewStatusPillEl, 'state-pill--smile-locked', 'Smile locked', 'smile');
        updatePill(previewStatusPillEl, 'state-pill--smile-locked', 'Smile locked', 'smile');
        if (overviewStatusDescEl) {
          overviewStatusDescEl.textContent = 'Smile locked · Detection sustained.';
        }
        if (previewStatusMessageEl) {
          previewStatusMessageEl.textContent = 'Smile locked · Detection sustained.';
        }
        setActiveStateListItem('smile');
        break;

      default:
        break;
    }
  }

  /* ------------------------------------------------------------------------
     5B. STAGE 5 (CAPTURE FEEDBACK & AUTO-SMILE TOGGLE SYNC)
     ------------------------------------------------------------------------ */

  function syncAutoSmileControls(enabled) {
    if (autoSmilePanelInput) autoSmilePanelInput.checked = enabled;
    if (autoSmileCameraInput) autoSmileCameraInput.checked = enabled;
    if (autoModeBadgeEl) {
      autoModeBadgeEl.textContent = enabled ? 'Auto-Smile: On' : 'Auto-Smile: Off';
    }
  }

  function showStatusNotice(pillClass, pillLabel, iconKey, message, activeItemKey, durationMs = 0) {
    if (captureBannerTimerId !== null) {
      window.clearTimeout(captureBannerTimerId);
      captureBannerTimerId = null;
    }
    lastRenderedStateKey = null;

    updatePill(overviewStatusPillEl, pillClass, pillLabel, iconKey);
    updatePill(previewStatusPillEl, pillClass, pillLabel, iconKey);
    if (overviewStatusDescEl) overviewStatusDescEl.textContent = message;
    if (previewStatusMessageEl) previewStatusMessageEl.textContent = message;
    if (activeItemKey) setActiveStateListItem(activeItemKey);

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
        showStatusNotice('state-pill--captured', 'Captured', 'captured', message, 'captured', 1800);
        break;
      case 'no-camera':
        showStatusNotice('state-pill--error', 'Camera off', 'error', message, 'idle', 2000);
        break;
      case 'confirm-delete':
        showStatusNotice('state-pill--error', 'Confirm delete', 'error', message, null, 2500);
        break;
      case 'deleted':
        showStatusNotice('state-pill--idle', 'Deleted', 'idle', message, null, 2200);
        break;
      case 'restored':
        showStatusNotice('state-pill--face-detected', 'Restored', 'ready', message, null, 1800);
        break;
      case 'downloaded':
      case 'retake':
        showStatusNotice('state-pill--face-detected', 'Ready', 'ready', message, null, 1600);
        break;
      case 'empty-gallery':
      case 'no-selection':
      case 'error':
        showStatusNotice('state-pill--idle', 'Notice', 'idle', message, null, 1800);
        break;
      default:
        break;
    }
  }

  /* ------------------------------------------------------------------------
     6. STAGE 2 WEBCAM STREAM MANAGEMENT
     ------------------------------------------------------------------------ */

  function releaseActiveStream() {
    window.SmileCaptureDetection?.stopDetection();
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
        video: { deviceId: { exact: deviceId } },
        audio: false,
      };
    }

    return {
      video: {
        facingMode: exactFacing ? { exact: facingMode } : { ideal: facingMode },
      },
      audio: false,
    };
  }

  async function startCamera(options = {}) {
    if (isRequestingCamera) return;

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

    // Start Stage 4 detection loop if Stage 3 classifiers are ready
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
     7. INITIALIZATION & EVENT LISTENERS
     ------------------------------------------------------------------------ */
  if (window.SmileCaptureDetection) {
    window.SmileCaptureDetection.configure({
      video: videoEl,
      preview: previewContainerEl,
      overlayCanvas: overlayCanvasEl,
      onStateChange: handleDetectionStateChange,
    });
  }

  if (window.SmileCaptureGallery) {
    const initialAuto = autoSmileCameraInput
      ? autoSmileCameraInput.checked
      : autoSmilePanelInput
        ? autoSmilePanelInput.checked
        : true;

    syncAutoSmileControls(initialAuto);

    window.SmileCaptureGallery.configure({
      video: videoEl,
      preview: previewContainerEl,
      capturedPreviewImg: capturedPreviewImgEl,
      shutterFlash: shutterFlashEl,
      gallerySection: gallerySectionEl,
      galleryStrip: galleryStripEl,
      galleryCount: galleryCountEl,
      downloadBtn,
      undoBtn,
      retakeBtn,
      viewGalleryBtn,
      initialAutoSmile: initialAuto,
      isCameraLive: () => Boolean(activeStream),
      isMirrored: () => currentFacingMode !== 'environment',
      startCamera: () => startCamera({ facingMode: currentFacingMode }),
      onCaptureFeedback: handleCaptureFeedback,
      onAutoModeChange: syncAutoSmileControls,
    });
  }

  if (shutterBtn) {
    shutterBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.capturePhoto('manual');
    });
  }

  if (retakeBtn) {
    retakeBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.retakePhoto();
    });
  }

  if (viewGalleryBtn) {
    viewGalleryBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.viewGallery();
    });
  }

  if (downloadBtn) {
    downloadBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.downloadSelected();
    });
  }

  if (undoBtn) {
    undoBtn.addEventListener('click', () => {
      window.SmileCaptureGallery?.undoDelete();
    });
  }

  [autoSmilePanelInput, autoSmileCameraInput].forEach((checkbox) => {
    if (!checkbox) return;
    checkbox.addEventListener('change', (event) => {
      const enabled = Boolean(event.target.checked);
      syncAutoSmileControls(enabled);
      window.SmileCaptureGallery?.setAutoSmileEnabled(enabled);
    });
  });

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

  // Initialize Stage 2 UI and begin Stage 3 OpenCV + Haar Cascade loading
  setCameraUIState(CAMERA_STATES.OFF);
  if (window.SmileCaptureCascades) {
    window.SmileCaptureCascades.initialize(handleCascadeStatus).catch(() => {
      // Failure status is already reported cleanly via handleCascadeStatus
    });
  }
})();
