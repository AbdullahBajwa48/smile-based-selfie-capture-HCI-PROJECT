/**
 * Smile Capture — Photo Capture, Auto-Smile Trigger, Web Audio Shutter & Gallery
 *
 * Reads captureCooldown and SAVE_MIRRORED lazily from window.SPEC_SHEET (app.js).
 * Captures clean photos directly from the hidden raw <video> source (no UI overlays),
 * plays a Web Audio synthesized shutter click alongside the flash, and manages the
 * session gallery (newest-first, Retake, two-step Delete + Undo, PNG Download).
 */

(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     1. STATE & ELEMENT REFERENCES
     ------------------------------------------------------------------------ */
  let videoEl = null;
  let previewEl = null;
  let capturedPreviewImgEl = null;
  let shutterFlashEl = null;

  let gallerySectionEl = null;
  let galleryStripEl = null;
  let galleryCountEl = null;
  let downloadBtn = null;
  let deleteSelectedBtn = null;
  let deleteSelectedLabelEl = null;
  let savedPhotoBannerEl = null;
  let savedPhotoLabelEl = null;
  let photoNavControlsEl = null;
  let prevPhotoBtn = null;
  let nextPhotoBtn = null;
  let undoBtn = null;
  let retakeBtn = null;
  let viewGalleryBtn = null;

  let isCameraLiveFn = () => false;
  let isMirroredFn = () => true;
  let startCameraFn = null;
  let onCaptureFeedbackFn = null;
  let onAutoModeChangeFn = null;
  let onMuteChangeFn = null;

  const captureCanvas = document.createElement('canvas');
  const captureCtx = captureCanvas.getContext('2d');

  // Web Audio API shutter sound state (synthesized locally, no audio files)
  let audioCtx = null;
  let isMuted = false;

  // Session-only gallery state (newest photo inserted at index 0)
  let captures = [];
  let selectedId = null;
  let isViewingSelectedPhoto = false;
  let lastDeleted = null; // { item, index, previousSelectedId }
  let pendingDeleteId = null;
  let pendingDeleteTimerId = null;
  let nextPhotoId = 1;

  // Automatic capture state & cooldown
  let autoSmileEnabled = true;
  let isCapturing = false;
  let hasCapturedCurrentSmile = false;
  let lastAutoCaptureTime = 0;
  let lastTriggerReason = 'Idle — waiting for camera';

  /* ------------------------------------------------------------------------
     2. SPEC SHEET ACCESS & FILENAME HELPERS
     ------------------------------------------------------------------------ */

  function getSpec() {
    return window.SPEC_SHEET || {};
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function buildFilename(date) {
    const yyyy = date.getFullYear();
    const mm = pad2(date.getMonth() + 1);
    const dd = pad2(date.getDate());
    const hh = pad2(date.getHours());
    const min = pad2(date.getMinutes());
    const ss = pad2(date.getSeconds());
    return `smile-capture-${yyyy}-${mm}-${dd}-${hh}${min}${ss}.png`;
  }

  function formatTimeLabel(date) {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  }

  /* ------------------------------------------------------------------------
     3. WEB AUDIO API SHUTTER SOUND
     ------------------------------------------------------------------------ */

  /**
   * Lazily initializes and resumes AudioContext on the first user gesture so
   * browsers allow shutter audio playback without blocking.
   */
  function unlockAudio() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!audioCtx) {
      audioCtx = new AudioCtx();
    }
    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  /**
   * Synthesizes a crisp mechanical shutter click using a brief filtered noise
   * burst plus a short high-to-low click transient (100% offline).
   */
  function playShutterSound() {
    if (isMuted) return;

    const ctx = unlockAudio();
    if (!ctx || ctx.state !== 'running') return;

    try {
      const now = ctx.currentTime;

      // Short mechanical click transient
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1150, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.032);
      oscGain.gain.setValueAtTime(0.18, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      osc.connect(oscGain);
      oscGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.038);

      // Subtle shutter curtain noise burst
      const duration = 0.045;
      const sampleCount = Math.floor(ctx.sampleRate * duration);
      const noiseBuffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i += 1) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
      }

      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2400, now);
      filter.Q.setValueAtTime(1.2, now);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.22, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + duration);
    } catch {
      // Ignore audio errors if browser blocks playback before gesture
    }
  }

  function setMuted(muted) {
    isMuted = Boolean(muted);
    if (!isMuted) {
      unlockAudio();
    }
    if (typeof onMuteChangeFn === 'function') {
      onMuteChangeFn(isMuted);
    }
  }

  /* ------------------------------------------------------------------------
     4. RESOURCE CLEANUP & CAPTURE FEEDBACK
     ------------------------------------------------------------------------ */

  function revokeItemUrl(item) {
    if (item?.objectUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(item.objectUrl);
    }
  }

  function clearPendingDeleteConfirm() {
    pendingDeleteId = null;
    if (pendingDeleteTimerId !== null) {
      window.clearTimeout(pendingDeleteTimerId);
      pendingDeleteTimerId = null;
    }
  }

  function triggerShutterFlash() {
    if (!shutterFlashEl) return;
    shutterFlashEl.classList.remove('shutter-flash--active');
    void shutterFlashEl.offsetWidth;
    shutterFlashEl.classList.add('shutter-flash--active');
  }

  function notifyFeedback(type, message, extra = {}) {
    if (typeof onCaptureFeedbackFn === 'function') {
      onCaptureFeedbackFn({ type, message, ...extra });
    }
  }

  /* ------------------------------------------------------------------------
     5. LARGE PREVIEW & GALLERY RENDERING
     ------------------------------------------------------------------------ */

  function getSelectedCapture() {
    return captures.find((item) => item.id === selectedId) || null;
  }

  function updateLargePreview() {
    if (!previewEl || !capturedPreviewImgEl) return;

    const selected = getSelectedCapture();
    const selectedIndex = selected ? captures.findIndex((item) => item.id === selected.id) : -1;

    if (isViewingSelectedPhoto && selected && selectedIndex >= 0) {
      capturedPreviewImgEl.src = selected.objectUrl;
      capturedPreviewImgEl.alt = `Captured selfie ${selectedIndex + 1} of ${captures.length} from ${selected.timeLabel}`;
      capturedPreviewImgEl.hidden = false;
      previewEl.classList.add('is-viewing-photo');
      if (savedPhotoBannerEl) savedPhotoBannerEl.hidden = false;
      if (savedPhotoLabelEl) {
        savedPhotoLabelEl.textContent = `Photo ${selectedIndex + 1} of ${captures.length} · ${selected.timeLabel}`;
      }
      if (photoNavControlsEl) photoNavControlsEl.hidden = false;
      if (prevPhotoBtn) {
        const atStart = selectedIndex <= 0;
        prevPhotoBtn.disabled = atStart;
        prevPhotoBtn.title = atStart ? 'First captured photo' : 'Previous photo (Left Arrow)';
      }
      if (nextPhotoBtn) {
        const atEnd = selectedIndex >= captures.length - 1;
        nextPhotoBtn.disabled = atEnd;
        nextPhotoBtn.title = atEnd ? 'Last captured photo' : 'Next photo (Right Arrow)';
      }
    } else {
      isViewingSelectedPhoto = false;
      capturedPreviewImgEl.hidden = true;
      capturedPreviewImgEl.removeAttribute('src');
      previewEl.classList.remove('is-viewing-photo');
      if (savedPhotoBannerEl) savedPhotoBannerEl.hidden = true;
      if (photoNavControlsEl) photoNavControlsEl.hidden = true;
    }
  }

  function updateActionButtons() {
    const hasPhotos = captures.length > 0;
    const selected = getSelectedCapture();

    if (galleryCountEl) {
      galleryCountEl.textContent = `${captures.length} ${captures.length === 1 ? 'photo' : 'photos'}`;
    }

    if (downloadBtn) {
      downloadBtn.disabled = !selected;
    }

    if (deleteSelectedBtn) {
      const isArmed = Boolean(selected && pendingDeleteId === selected.id);
      deleteSelectedBtn.disabled = !selected;
      deleteSelectedBtn.classList.toggle('action-btn--danger-armed', isArmed);
      deleteSelectedBtn.setAttribute(
        'aria-label',
        !selected
          ? 'Delete selected photo'
          : isArmed
            ? `Confirm delete selected photo from ${selected.timeLabel}`
            : `Delete selected photo from ${selected.timeLabel}`
      );
      if (deleteSelectedLabelEl) {
        deleteSelectedLabelEl.textContent = isArmed ? 'Confirm Delete' : 'Delete';
      }
    }

    if (undoBtn) {
      const canUndo = Boolean(lastDeleted);
      undoBtn.disabled = !canUndo;
      undoBtn.classList.toggle('undo-btn--available', canUndo);
    }

    if (viewGalleryBtn) {
      viewGalleryBtn.disabled = !hasPhotos;
    }
  }

  function renderGallery() {
    if (!galleryStripEl) return;

    galleryStripEl.innerHTML = '';

    if (captures.length === 0) {
      const emptyEl = document.createElement('p');
      emptyEl.className = 'gallery-empty';
      emptyEl.textContent = 'No captures yet. Start the camera and smile, or press Take Photo.';
      galleryStripEl.appendChild(emptyEl);
      updateActionButtons();
      updateLargePreview();
      return;
    }

    captures.forEach((item) => {
      const isSelected = item.id === selectedId;
      const isArmedForDelete = item.id === pendingDeleteId;
      const sourceLabel = item.source === 'auto' ? 'Auto-captured' : 'Manual';

      const card = document.createElement('article');
      card.className = `thumb-card${isSelected ? ' thumb-card--selected' : ''}`;
      card.setAttribute('role', 'listitem');
      card.dataset.captureId = String(item.id);

      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = 'thumb-select-btn';
      selectBtn.setAttribute(
        'aria-label',
        `${isSelected ? 'Selected' : 'Preview'} ${sourceLabel.toLowerCase()} selfie from ${item.timeLabel}`
      );
      selectBtn.setAttribute('aria-pressed', String(isSelected));
      selectBtn.addEventListener('click', () => {
        selectCapture(item.id, true);
      });

      const visual = document.createElement('div');
      visual.className = 'thumb-visual';

      const img = document.createElement('img');
      img.className = 'thumb-img';
      img.src = item.objectUrl;
      img.alt = `Captured selfie (${item.timeLabel})`;

      visual.appendChild(img);

      if (isSelected) {
        const badge = document.createElement('span');
        badge.className = 'thumb-selected-badge';
        badge.textContent = 'Selected';
        visual.appendChild(badge);
      }

      const timeEl = document.createElement('span');
      timeEl.className = 'thumb-time';
      timeEl.textContent = item.timeLabel;
      visual.appendChild(timeEl);

      selectBtn.appendChild(visual);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = `thumb-delete-btn${isArmedForDelete ? ' thumb-delete-btn--armed' : ''}`;
      delBtn.setAttribute(
        'aria-label',
        isArmedForDelete
          ? `Confirm delete capture from ${item.timeLabel}`
          : `Delete capture from ${item.timeLabel}`
      );
      delBtn.title = isArmedForDelete
        ? 'Click again to confirm deletion'
        : 'Delete capture';

      const delVisual = document.createElement('span');
      delVisual.className = 'thumb-delete-visual';
      delVisual.setAttribute('aria-hidden', 'true');
      delVisual.textContent = isArmedForDelete ? '!' : '×';
      delBtn.appendChild(delVisual);

      delBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        requestDeleteCapture(item.id);
      });

      card.appendChild(selectBtn);
      card.appendChild(delBtn);
      galleryStripEl.appendChild(card);
    });

    updateActionButtons();
    updateLargePreview();
  }

  /* ------------------------------------------------------------------------
     6. CLEAN PHOTO CAPTURE (FROM HIDDEN RAW <video>, UNMIRRORED BY DEFAULT)
     ------------------------------------------------------------------------ */

  async function capturePhoto(source = 'manual') {
    if (isCapturing) return null;

    if (source === 'manual') {
      unlockAudio();
    }

    if (!isCameraLiveFn() || !videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
      if (source === 'manual') {
        notifyFeedback('no-camera', 'Start the camera before taking a photo.');
      }
      return null;
    }

    isCapturing = true;

    try {
      const width = videoEl.videoWidth;
      const height = videoEl.videoHeight;

      if (captureCanvas.width !== width || captureCanvas.height !== height) {
        captureCanvas.width = width;
        captureCanvas.height = height;
      }

      // Draw from hidden raw <video> with no overlays; unmirrored unless SAVE_MIRRORED is true
      const shouldMirrorSaved = Boolean(getSpec().SAVE_MIRRORED) && isMirroredFn();
      captureCtx.save();
      captureCtx.setTransform(1, 0, 0, 1, 0, 0);
      if (shouldMirrorSaved) {
        captureCtx.translate(width, 0);
        captureCtx.scale(-1, 1);
      }
      captureCtx.drawImage(videoEl, 0, 0, width, height);
      captureCtx.restore();

      const blob = await new Promise((resolve) => {
        if (typeof captureCanvas.toBlob === 'function') {
          captureCanvas.toBlob((result) => resolve(result), 'image/png');
        } else {
          resolve(null);
        }
      });

      if (!blob) {
        notifyFeedback('error', 'Could not capture photograph from camera.');
        return null;
      }

      const now = new Date();
      const objectUrl = URL.createObjectURL(blob);
      const entry = {
        id: nextPhotoId++,
        objectUrl,
        blob,
        filename: buildFilename(now),
        timeLabel: formatTimeLabel(now),
        createdAt: now.getTime(),
        source,
      };

      captures.unshift(entry);
      selectedId = entry.id;
      isViewingSelectedPhoto = false;
      clearPendingDeleteConfirm();

      if (source === 'manual') {
        lastTriggerReason = 'Manual shutter clicked';
      }

      triggerShutterFlash();
      playShutterSound();
      renderGallery();
      notifyFeedback('captured', 'Photo saved to recent captures.', { entry, source });

      return entry;
    } finally {
      isCapturing = false;
    }
  }

  function handleDetectionUpdate({
    state,
    smileFrameCount = 0,
    requiredFrames = 6,
    smileHoldElapsedMs = 0,
    requiredHoldMs = 0,
    cooldownRemainingMs = 0,
    smileActiveInFrame,
  }) {
    const STATES = window.SmileCaptureDetection?.DETECTION_STATES;
    if (!STATES) return;

    const isSmilingNow =
      typeof smileActiveInFrame === 'boolean'
        ? smileActiveInFrame
        : state === STATES.SMILE_DETECTED || state === STATES.SMILE_LOCKED;

    if (cooldownRemainingMs > 0) {
      if (!isSmilingNow) {
        hasCapturedCurrentSmile = false;
      }
      lastTriggerReason = `Cooldown: ready in ${Math.ceil(cooldownRemainingMs / 1000)}s`;
      return;
    }

    if (state !== STATES.SMILE_LOCKED) {
      // Clear single-smile capture latch only when the smile actually ends so one
      // continuous smile cannot create repeated captures across cooldowns.
      const counterCleared =
        requiredHoldMs > 0
          ? smileHoldElapsedMs === 0
          : smileFrameCount <= Math.max(0, requiredFrames - 2);
      if (state === STATES.IDLE || state === STATES.CAMERA_READY || (!isSmilingNow && counterCleared)) {
        hasCapturedCurrentSmile = false;
      }
      if (state === STATES.IDLE) {
        lastTriggerReason = 'Idle — camera stopped';
      } else if (state === STATES.SMILE_DETECTED) {
        lastTriggerReason =
          requiredHoldMs > 0
            ? `Holding smile (${(smileHoldElapsedMs / 1000).toFixed(1)}s / ${(requiredHoldMs / 1000).toFixed(1)}s)`
            : `Counting smile frames (${smileFrameCount}/${requiredFrames})`;
      } else {
        lastTriggerReason = `Blocked: state=${state} (requires SMILE_LOCKED)`;
      }
      return;
    }

    if (!autoSmileEnabled) {
      lastTriggerReason = 'Blocked: Auto-Smile is off';
      return;
    }

    if (isViewingSelectedPhoto) {
      lastTriggerReason = 'Blocked: viewing saved photo';
      return;
    }

    if (hasCapturedCurrentSmile) {
      lastTriggerReason = 'Blocked: current smile already captured (relax to reset)';
      return;
    }

    if (isCapturing) {
      lastTriggerReason = 'Blocked: capture in progress';
      return;
    }

    const now = Date.now();
    const cooldownMs = getSpec().captureCooldown;
    const elapsed = now - lastAutoCaptureTime;
    if (elapsed < cooldownMs) {
      lastTriggerReason = `Cooldown: ready in ${Math.ceil((cooldownMs - elapsed) / 1000)}s`;
      return;
    }

    hasCapturedCurrentSmile = true;
    lastTriggerReason =
      requiredHoldMs > 0
        ? `Auto-captured: SMILE_LOCKED (${(requiredHoldMs / 1000).toFixed(1)}s hold complete)`
        : `Auto-captured: SMILE_LOCKED (${smileFrameCount}/${requiredFrames} consecutive frames)`;
    capturePhoto('auto').then((entry) => {
      if (entry) {
        const finishedAt = Date.now();
        lastAutoCaptureTime = finishedAt;
        window.SmileCaptureDetection?.setCooldownUntil?.(finishedAt + cooldownMs);
        window.SmileCaptureDetection?._internal?.resetStability?.();
      } else {
        hasCapturedCurrentSmile = false;
        lastTriggerReason = 'Auto-capture skipped: camera frame not ready';
      }
    });
  }

  /* ------------------------------------------------------------------------
     7. GALLERY ACTIONS (SELECT, RETAKE, VIEW, DELETE, UNDO, DOWNLOAD)
     ------------------------------------------------------------------------ */

  function selectCapture(id, openLargePreview = true) {
    const exists = captures.some((item) => item.id === id);
    if (!exists) return;

    selectedId = id;
    isViewingSelectedPhoto = Boolean(openLargePreview);
    clearPendingDeleteConfirm();
    renderGallery();

    if (galleryStripEl) {
      const cardEl = galleryStripEl.querySelector?.(`[data-capture-id="${id}"]`);
      if (cardEl && typeof cardEl.scrollIntoView === 'function') {
        const prefersReducedMotion =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        cardEl.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'nearest',
          inline: 'nearest',
        });
      }
    }
  }

  function selectPreviousCapture() {
    if (captures.length === 0) return false;
    const currentIndex = captures.findIndex((item) => item.id === selectedId);
    if (currentIndex <= 0) return false;
    const target = captures[currentIndex - 1];
    selectCapture(target.id, true);
    notifyFeedback('navigated', `Viewing photo ${currentIndex} of ${captures.length}.`);
    return true;
  }

  function selectNextCapture() {
    if (captures.length === 0) return false;
    const currentIndex = captures.findIndex((item) => item.id === selectedId);
    if (currentIndex < 0 || currentIndex >= captures.length - 1) return false;
    const target = captures[currentIndex + 1];
    selectCapture(target.id, true);
    notifyFeedback('navigated', `Viewing photo ${currentIndex + 2} of ${captures.length}.`);
    return true;
  }

  function retakePhoto() {
    isViewingSelectedPhoto = false;
    hasCapturedCurrentSmile = false;
    window.SmileCaptureDetection?._internal?.resetStability?.();
    clearPendingDeleteConfirm();
    updateLargePreview();
    lastTriggerReason = 'Retake requested — stability reset';

    if (!isCameraLiveFn() && typeof startCameraFn === 'function') {
      startCameraFn();
      return;
    }

    notifyFeedback('retake', 'Live camera ready for retake.');
  }

  function viewGallery() {
    if (captures.length === 0) {
      notifyFeedback('empty-gallery', 'No captures yet. Take a photo first.');
      return;
    }

    if (!selectedId && captures[0]) {
      selectedId = captures[0].id;
    }

    isViewingSelectedPhoto = true;
    renderGallery();

    if (gallerySectionEl && typeof gallerySectionEl.scrollIntoView === 'function') {
      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      gallerySectionEl.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'nearest',
      });
    }
  }

  function requestDeleteSelected() {
    const selected = getSelectedCapture();
    if (!selected) {
      notifyFeedback('no-selection', 'Select or capture a photo first.');
      return;
    }
    requestDeleteCapture(selected.id);
  }

  function requestDeleteCapture(id) {
    const index = captures.findIndex((item) => item.id === id);
    if (index === -1) return;

    if (pendingDeleteId !== id) {
      clearPendingDeleteConfirm();
      pendingDeleteId = id;
      renderGallery();
      notifyFeedback('confirm-delete', 'Press Delete again within 3 seconds to confirm removal.');

      pendingDeleteTimerId = window.setTimeout(() => {
        if (pendingDeleteId === id) {
          pendingDeleteId = null;
          pendingDeleteTimerId = null;
          renderGallery();
        }
      }, 3000);
      return;
    }

    deleteCaptureConfirmed(id);
  }

  function deleteCaptureConfirmed(id) {
    const index = captures.findIndex((item) => item.id === id);
    if (index === -1) return;

    clearPendingDeleteConfirm();

    if (lastDeleted?.item) {
      revokeItemUrl(lastDeleted.item);
    }

    const [removed] = captures.splice(index, 1);
    const previousSelectedId = selectedId;

    lastDeleted = {
      item: removed,
      index,
      previousSelectedId,
    };

    if (selectedId === removed.id) {
      selectedId = captures[0]?.id ?? null;
      if (!selectedId) {
        isViewingSelectedPhoto = false;
      }
    }

    renderGallery();
    notifyFeedback('deleted', 'Photo removed. Click Undo to restore.');
  }

  function undoDelete() {
    if (!lastDeleted) return;

    const { item, index } = lastDeleted;
    lastDeleted = null;
    clearPendingDeleteConfirm();

    const targetIndex = Math.max(0, Math.min(index, captures.length));
    captures.splice(targetIndex, 0, item);
    selectedId = item.id;

    renderGallery();
    notifyFeedback('restored', 'Deleted photo restored to gallery.');
  }

  function downloadSelected() {
    const selected = getSelectedCapture();
    if (!selected) {
      notifyFeedback('no-selection', 'Select or capture a photo to download.');
      return false;
    }

    const link = document.createElement('a');
    link.href = selected.objectUrl;
    link.download = selected.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();

    notifyFeedback('downloaded', `Downloaded ${selected.filename}.`);
    return true;
  }

  function setAutoSmileEnabled(enabled) {
    autoSmileEnabled = Boolean(enabled);
    hasCapturedCurrentSmile = false;
    window.SmileCaptureDetection?._internal?.resetStability?.();
    lastTriggerReason = autoSmileEnabled
      ? 'Auto-Smile enabled — stability reset'
      : 'Auto-Smile disabled (manual shutter only)';
    if (typeof onAutoModeChangeFn === 'function') {
      onAutoModeChangeFn(autoSmileEnabled);
    }
  }

  function dispose() {
    clearPendingDeleteConfirm();
    captures.forEach(revokeItemUrl);
    captures = [];
    selectedId = null;
    isViewingSelectedPhoto = false;

    if (lastDeleted?.item) {
      revokeItemUrl(lastDeleted.item);
      lastDeleted = null;
    }

    if (audioCtx && typeof audioCtx.close === 'function') {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  }

  /* ------------------------------------------------------------------------
     8. INITIALIZATION
     ------------------------------------------------------------------------ */

  function configure(options = {}) {
    videoEl = options.video || null;
    previewEl = options.preview || null;
    capturedPreviewImgEl = options.capturedPreviewImg || null;
    shutterFlashEl = options.shutterFlash || null;

    gallerySectionEl = options.gallerySection || null;
    galleryStripEl = options.galleryStrip || null;
    galleryCountEl = options.galleryCount || null;
    downloadBtn = options.downloadBtn || null;
    deleteSelectedBtn = options.deleteSelectedBtn || null;
    deleteSelectedLabelEl = options.deleteSelectedLabel || null;
    savedPhotoBannerEl = options.savedPhotoBanner || null;
    savedPhotoLabelEl = options.savedPhotoLabel || null;
    photoNavControlsEl = options.photoNavControls || null;
    prevPhotoBtn = options.prevPhotoBtn || null;
    nextPhotoBtn = options.nextPhotoBtn || null;
    undoBtn = options.undoBtn || null;
    retakeBtn = options.retakeBtn || null;
    viewGalleryBtn = options.viewGalleryBtn || null;

    isCameraLiveFn = typeof options.isCameraLive === 'function' ? options.isCameraLive : () => false;
    isMirroredFn = typeof options.isMirrored === 'function' ? options.isMirrored : () => true;
    startCameraFn = typeof options.startCamera === 'function' ? options.startCamera : null;
    onCaptureFeedbackFn =
      typeof options.onCaptureFeedback === 'function' ? options.onCaptureFeedback : null;
    onAutoModeChangeFn =
      typeof options.onAutoModeChange === 'function' ? options.onAutoModeChange : null;
    onMuteChangeFn =
      typeof options.onMuteChange === 'function' ? options.onMuteChange : null;

    if (typeof options.initialAutoSmile === 'boolean') {
      autoSmileEnabled = options.initialAutoSmile;
    }

    renderGallery();
  }

  window.addEventListener('pagehide', dispose);
  window.addEventListener('beforeunload', dispose);

  window.SmileCaptureGallery = {
    configure,
    unlockAudio,
    playShutterSound,
    setMuted,
    isMuted: () => isMuted,
    capturePhoto,
    handleDetectionUpdate,
    selectCapture,
    selectPreviousCapture,
    selectNextCapture,
    retakePhoto,
    viewGallery,
    requestDeleteCapture,
    requestDeleteSelected,
    undoDelete,
    downloadSelected,
    setAutoSmileEnabled,
    getState: () => ({
      count: captures.length,
      selectedId,
      isViewingSelectedPhoto,
      canUndo: Boolean(lastDeleted),
      autoSmileEnabled,
      isMuted,
      pendingDeleteId,
      lastTriggerReason,
      captures: captures.map((c) => ({
        id: c.id,
        filename: c.filename,
        timeLabel: c.timeLabel,
        source: c.source,
      })),
    }),
    dispose,
  };
})();
