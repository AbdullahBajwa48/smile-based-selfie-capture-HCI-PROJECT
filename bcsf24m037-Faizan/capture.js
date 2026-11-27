/**
 * Smile Capture — Stage 5: Photo Capture, Auto-Smile Trigger & Gallery Manager
 *
 * Responsibilities:
 *  - Manual photo capture from the live webcam stream via an offscreen <canvas>.
 *  - Automatic smile capture triggered by Stage 4's SMILE_LOCKED state with
 *    duplicate-lock latch, 3000 ms cooldown, and Auto-Smile toggle support.
 *  - Session gallery management (newest-first thumbnails, selection preview,
 *    empty state, Retake, single-item Delete with visual confirm/Undo restoration,
 *    and PNG Download with timestamped filenames).
 *  - Clean Blob/ObjectURL lifecycle management (no Stage 4 detection duplication).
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
  let undoBtn = null;
  let retakeBtn = null;
  let viewGalleryBtn = null;

  let isCameraLiveFn = () => false;
  let isMirroredFn = () => true;
  let startCameraFn = null;
  let onCaptureFeedbackFn = null;
  let onAutoModeChangeFn = null;

  const captureCanvas = document.createElement('canvas');
  const captureCtx = captureCanvas.getContext('2d');

  // Session-only gallery state (newest photo inserted at index 0)
  let captures = [];
  let selectedId = null;
  let isViewingSelectedPhoto = false;
  let lastDeleted = null; // { item, index, previousSelectedId }
  let pendingDeleteId = null;
  let pendingDeleteTimerId = null;
  let nextPhotoId = 1;

  // Automatic capture state & 3000 ms cooldown
  let autoSmileEnabled = true;
  let isCapturing = false;
  let hasCapturedCurrentSmile = false;
  let lastAutoCaptureTime = 0;

  /* ------------------------------------------------------------------------
     2. FILENAME & TIMESTAMP HELPERS
     ------------------------------------------------------------------------ */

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

  function getCooldownMs() {
    return window.SmileCaptureDetection?.DETECTION_CONFIG?.captureCooldown ?? 3000;
  }

  /* ------------------------------------------------------------------------
     3. RESOURCE CLEANUP & CAPTURE FEEDBACK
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
    // Force reflow so consecutive captures replay the flash smoothly
    void shutterFlashEl.offsetWidth;
    shutterFlashEl.classList.add('shutter-flash--active');
  }

  function notifyFeedback(type, message, extra = {}) {
    if (typeof onCaptureFeedbackFn === 'function') {
      onCaptureFeedbackFn({ type, message, ...extra });
    }
  }

  /* ------------------------------------------------------------------------
     4. LARGE PREVIEW & GALLERY RENDERING
     ------------------------------------------------------------------------ */

  function getSelectedCapture() {
    return captures.find((item) => item.id === selectedId) || null;
  }

  function updateLargePreview() {
    if (!previewEl || !capturedPreviewImgEl) return;

    const selected = getSelectedCapture();
    if (isViewingSelectedPhoto && selected) {
      capturedPreviewImgEl.src = selected.objectUrl;
      capturedPreviewImgEl.alt = `Captured selfie from ${selected.timeLabel}`;
      capturedPreviewImgEl.hidden = false;
      previewEl.classList.add('is-viewing-photo');
    } else {
      isViewingSelectedPhoto = false;
      capturedPreviewImgEl.hidden = true;
      capturedPreviewImgEl.removeAttribute('src');
      previewEl.classList.remove('is-viewing-photo');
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
      emptyEl.textContent = 'No captures yet. Start the camera and smile or press the shutter button.';
      galleryStripEl.appendChild(emptyEl);
      updateActionButtons();
      updateLargePreview();
      return;
    }

    captures.forEach((item) => {
      const isSelected = item.id === selectedId;
      const isArmedForDelete = item.id === pendingDeleteId;

      const card = document.createElement('article');
      card.className = `thumb-card${isSelected ? ' thumb-card--selected' : ''}`;
      card.setAttribute('role', 'listitem');
      card.dataset.captureId = String(item.id);

      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = 'thumb-select-btn';
      selectBtn.setAttribute(
        'aria-label',
        `${isSelected ? 'Selected capture' : 'Select capture'} from ${item.timeLabel}`
      );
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
     5. PHOTO CAPTURE (MANUAL & AUTOMATIC)
     ------------------------------------------------------------------------ */

  /**
   * Captures a frame from the live webcam stream onto an offscreen canvas,
   * preserving natural aspect ratio and front-camera mirroring without overlays.
   */
  async function capturePhoto(source = 'manual') {
    if (isCapturing) return null;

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

      captureCtx.save();
      captureCtx.setTransform(1, 0, 0, 1, 0, 0);
      if (isMirroredFn()) {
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

      // Insert newest capture first without interrupting live webcam preview
      captures.unshift(entry);
      selectedId = entry.id;
      isViewingSelectedPhoto = false;
      clearPendingDeleteConfirm();

      triggerShutterFlash();
      renderGallery();
      notifyFeedback('captured', 'Photo saved to recent captures.', { entry, source });

      return entry;
    } finally {
      isCapturing = false;
    }
  }

  /**
   * Monitors Stage 4 detection updates and triggers auto-capture on SMILE_LOCKED.
   */
  function handleDetectionUpdate({ state }) {
    const STATES = window.SmileCaptureDetection?.DETECTION_STATES;
    if (!STATES) return;

    if (state !== STATES.SMILE_LOCKED) {
      // Smile was lost or camera stopped; allow a future smile to trigger capture
      hasCapturedCurrentSmile = false;
      return;
    }

    if (!autoSmileEnabled || hasCapturedCurrentSmile || isCapturing) {
      return;
    }

    const now = Date.now();
    const cooldownMs = getCooldownMs();
    if (now - lastAutoCaptureTime < cooldownMs) {
      return;
    }

    hasCapturedCurrentSmile = true;
    lastAutoCaptureTime = now;
    capturePhoto('auto');
  }

  /* ------------------------------------------------------------------------
     6. GALLERY ACTIONS (SELECT, RETAKE, VIEW, DELETE, UNDO, DOWNLOAD)
     ------------------------------------------------------------------------ */

  function selectCapture(id, openLargePreview = true) {
    const exists = captures.some((item) => item.id === id);
    if (!exists) return;

    selectedId = id;
    isViewingSelectedPhoto = Boolean(openLargePreview);
    clearPendingDeleteConfirm();
    renderGallery();
  }

  /**
   * Returns to the live camera preview without deleting any gallery photos.
   */
  function retakePhoto() {
    isViewingSelectedPhoto = false;
    hasCapturedCurrentSmile = false;
    clearPendingDeleteConfirm();
    updateLargePreview();

    if (!isCameraLiveFn() && typeof startCameraFn === 'function') {
      startCameraFn();
      return;
    }

    notifyFeedback('retake', 'Live camera ready for retake.');
  }

  /**
   * Scrolls to the gallery and previews the selected photo (or focuses strip).
   */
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
      gallerySectionEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  /**
   * Prevents accidental deletion with a two-step inline confirmation on first click
   * (arms button for 3 seconds), then deletes on second click with Undo available.
   */
  function requestDeleteCapture(id) {
    const index = captures.findIndex((item) => item.id === id);
    if (index === -1) return;

    if (pendingDeleteId !== id) {
      clearPendingDeleteConfirm();
      pendingDeleteId = id;
      renderGallery();
      notifyFeedback('confirm-delete', 'Click delete again to remove photo.');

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

    // Permanently release any older un-restored deleted item before replacing Undo slot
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

  /**
   * Restores only the most recently deleted photograph to its original position.
   */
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

  /**
   * Downloads the currently selected captured PNG photograph.
   */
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
    if (!autoSmileEnabled) {
      hasCapturedCurrentSmile = false;
    }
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
  }

  /* ------------------------------------------------------------------------
     7. INITIALIZATION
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

    if (typeof options.initialAutoSmile === 'boolean') {
      autoSmileEnabled = options.initialAutoSmile;
    }

    renderGallery();
  }

  window.addEventListener('pagehide', dispose);
  window.addEventListener('beforeunload', dispose);

  window.SmileCaptureGallery = {
    configure,
    capturePhoto,
    handleDetectionUpdate,
    selectCapture,
    retakePhoto,
    viewGallery,
    requestDeleteCapture,
    undoDelete,
    downloadSelected,
    setAutoSmileEnabled,
    getState: () => ({
      count: captures.length,
      selectedId,
      isViewingSelectedPhoto,
      canUndo: Boolean(lastDeleted),
      autoSmileEnabled,
      pendingDeleteId,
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
