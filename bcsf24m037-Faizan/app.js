/**
 * Smile Capture — Stage 2: Webcam Integration
 *
 * Handles live webcam access, mirrored video preview, Start/Stop/Switch controls,
 * status indicator updates, and user-friendly error handling using the browser's
 * MediaDevices getUserMedia() API.
 *
 * Stage 2 scope only: No OpenCV.js, face/smile detection, or gallery capture logic.
 */

(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     1. DOM REFERENCES
     ------------------------------------------------------------------------ */
  const videoEl = document.getElementById('camera-video');
  const previewContainerEl = document.getElementById('camera-preview');

  const startBtn = document.getElementById('start-camera-btn');
  const stopBtn = document.getElementById('stop-camera-btn');
  const switchBtn = document.getElementById('switch-camera-btn');

  // Existing status UI elements across header, left panel, preview, and controls
  const headerStatusDotEl = document.getElementById('header-status-dot');
  const headerStatusTextEl = document.getElementById('header-status-text');

  const overviewStatusPillEl = document.getElementById('overview-status-pill');
  const overviewStatusDescEl = document.getElementById('overview-status-desc');

  const previewStatusDotEl = document.getElementById('preview-status-dot');
  const previewCameraLabelEl = document.getElementById('preview-camera-label');
  const previewSpecTagEl = document.getElementById('preview-spec-tag');
  const guideHintEl = document.getElementById('guide-hint');

  const previewStatusPillEl = document.getElementById('preview-status-pill');
  const previewStatusMessageEl = document.getElementById('preview-status-message');

  const cameraIndicatorTextEl = document.getElementById('camera-indicator-text');
  const stateItemIdleEl = document.getElementById('state-item-idle');
  const stateItemErrorEl = document.getElementById('state-item-error');

  /* ------------------------------------------------------------------------
     2. CAMERA STATE & STATUS CONFIGURATION
     ------------------------------------------------------------------------ */
  const CAMERA_STATES = {
    OFF: 'off',
    REQUESTING: 'requesting',
    RUNNING: 'running',
    DENIED: 'denied',
    UNAVAILABLE: 'unavailable',
    ERROR: 'error',
  };

  // Exact status messages required for Stage 2, paired with existing pill & dot styles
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
      guideHint: 'Live preview',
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
    error:
      '<svg class="pill-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
      '<path d="M10 3.5L17 16H3L10 3.5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>' +
      '<path d="M10 8.2V11.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
      '<circle cx="10" cy="13.8" r="0.9" fill="currentColor"/>' +
      '</svg>',
  };

  let activeStream = null;
  let currentFacingMode = 'user'; // Default to front-facing selfie camera
  let currentDeviceId = null;
  let videoDevices = [];
  let isRequestingCamera = false;
  let requestCounter = 0;

  /* ------------------------------------------------------------------------
     3. UI SYNCHRONIZATION HELPERS
     ------------------------------------------------------------------------ */

  /**
   * Updates a status pill element with an accessible icon, label, and state class.
   */
  function updatePill(pillEl, pillClass, label, iconKey) {
    if (!pillEl) return;
    pillEl.className = `state-pill ${pillClass}`;
    pillEl.innerHTML = `${PILL_ICONS[iconKey]}<span>${label}</span>`;
  }

  /**
   * Updates a status indicator dot color class.
   */
  function updateStatusDot(dotEl, dotClass) {
    if (!dotEl) return;
    dotEl.className = `status-dot ${dotClass}`;
  }

  /**
   * Synchronizes video mirroring and lens labels based on front vs rear camera.
   */
  function updateMirrorAndLensUI(isRunning) {
    const isFrontCamera = currentFacingMode !== 'environment';

    if (videoEl) {
      videoEl.classList.toggle('camera-video--mirrored', isFrontCamera);
    }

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

  /**
   * Updates all existing status indicators, buttons, and preview classes.
   */
  function setCameraUIState(state, customHint) {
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

    if (stateItemIdleEl && stateItemErrorEl) {
      stateItemIdleEl.classList.toggle('state-item--active', config.activeListItem === 'idle');
      stateItemErrorEl.classList.toggle('state-item--active', config.activeListItem === 'error');
    }

    // Button enabled/disabled states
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

    updateMirrorAndLensUI(isRunning);
  }

  /* ------------------------------------------------------------------------
     4. MEDIA STREAM MANAGEMENT
     ------------------------------------------------------------------------ */

  /**
   * Stops every media track on the active stream and detaches the video element.
   */
  function releaseActiveStream() {
    if (activeStream) {
      activeStream.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      activeStream = null;
    }

    if (videoEl && videoEl.srcObject) {
      videoEl.srcObject = null;
    }
  }

  /**
   * Queries available video input devices so Switch Camera only enables when supported.
   */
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

  /**
   * Maps browser getUserMedia DOMException errors to beginner-friendly Stage 2 states.
   */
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

  /**
   * Builds video-only MediaStreamConstraints without requesting audio/microphone.
   */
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

  /**
   * Requests webcam stream and attaches it to the live <video> preview.
   */
  async function startCamera(options = {}) {
    if (isRequestingCamera) return;

    // Verify secure context (HTTPS or localhost) and MediaDevices API support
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

    // Stop any previous stream before opening a new one (prevents hardware locks/leaks)
    releaseActiveStream();
    setCameraUIState(CAMERA_STATES.REQUESTING);

    let stream = null;
    try {
      const constraints = buildVideoConstraints({ deviceId, facingMode, exactFacing });
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      // If front-camera preference is overconstrained on a desktop webcam, fall back safely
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

    // If user clicked Stop while the permission prompt was pending, release immediately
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

      // Handle external camera disconnect or permission revocation
      videoTrack.onended = () => {
        if (activeStream === stream) {
          releaseActiveStream();
          setCameraUIState(CAMERA_STATES.OFF);
        }
      };
    }

    if (videoEl) {
      videoEl.srcObject = stream;
      try {
        await videoEl.play();
      } catch {
        // Autoplay with muted/playsinline may already be active; ignore play interruption
      }
    }

    await refreshVideoDevices();
    isRequestingCamera = false;
    setCameraUIState(CAMERA_STATES.RUNNING);
  }

  /**
   * Stops the active camera stream and resets UI to off state.
   */
  function stopCamera() {
    requestCounter += 1; // Cancel any pending getUserMedia request
    isRequestingCamera = false;
    releaseActiveStream();
    setCameraUIState(CAMERA_STATES.OFF);
  }

  /**
   * Switches between front and rear cameras (or cycles available video devices).
   */
  async function switchCamera() {
    if (isRequestingCamera || !activeStream) return;

    await refreshVideoDevices();
    if (videoDevices.length < 2) {
      setCameraUIState(CAMERA_STATES.RUNNING);
      return;
    }

    const nextFacingMode = currentFacingMode === 'user' ? 'environment' : 'user';

    // Pick next camera device from enumerated video inputs
    const currentIndex = videoDevices.findIndex((d) => d.deviceId === currentDeviceId);
    const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % videoDevices.length : 0;
    const nextDevice = videoDevices[nextIndex];

    const previousFacingMode = currentFacingMode;
    currentFacingMode = nextFacingMode;

    // Infer facing mode from device label when available (helps mirror rear cameras accurately)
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

    // If switching failed to start a stream, preserve previous facing preference
    if (!activeStream) {
      currentFacingMode = previousFacingMode;
    }
  }

  /* ------------------------------------------------------------------------
     5. EVENT LISTENERS & INITIALIZATION
     ------------------------------------------------------------------------ */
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

  // Update available camera list if a USB webcam is plugged/unplugged
  if (navigator.mediaDevices?.addEventListener) {
    navigator.mediaDevices.addEventListener('devicechange', async () => {
      await refreshVideoDevices();
      if (activeStream && switchBtn) {
        switchBtn.disabled = videoDevices.length < 2;
      }
    });
  }

  // Ensure camera hardware is released when leaving or refreshing the page
  window.addEventListener('pagehide', releaseActiveStream);
  window.addEventListener('beforeunload', releaseActiveStream);

  // Initialize Stage 2 UI in the "Camera is off." state
  setCameraUIState(CAMERA_STATES.OFF);
})();
