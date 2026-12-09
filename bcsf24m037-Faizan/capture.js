/**
 * Smile Detection — Capture, Smile Score Metadata, Gallery Grid & Photo Viewer
 *
 * Captures clean photos directly from the hidden raw <video> source (no UI overlays),
 * plays a synthesized Web Audio shutter sound alongside the flash, stores per-photo
 * smileScore and isFavorite metadata, renders the 3-column paginated Gallery grid with
 * top-left heart badges on favourites, and manages the Fullscreen Photo Viewer modal.
 */

(() => {
  'use strict';

  const ITEMS_PER_PAGE = 9;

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
  let gallerySearchInputEl = null;
  let galleryFilterSelectEl = null;
  let galleryPaginationEl = null;
  let gallerySelectBtn = null;
  let galleryBulkBarEl = null;
  let gallerySelectedCountEl = null;
  let gallerySelectAllBtn = null;
  let galleryDeleteSelectedBtn = null;
  let downloadBtn = null;
  let deleteSelectedBtn = null;
  let deleteSelectedLabelEl = null;
  let savedPhotoBannerEl = null;
  let savedPhotoLabelEl = null;
  let photoNavControlsEl = null;
  let prevPhotoBtn = null;
  let nextPhotoBtn = null;
  let retakeBtn = null;
  let viewGalleryBtn = null;

  // Confirm Delete Modal Elements (First-click Permanent Delete Dialog)
  let confirmDeleteModalEl = null;
  let confirmDeleteTitleEl = null;
  let confirmDeleteDescEl = null;
  let confirmDeleteCancelBtn = null;
  let confirmDeleteOkBtn = null;

  // Page 3 Result Elements
  let resultPhotoImgEl = null;
  let resultScoreValueEl = null;
  let resultTitleEl = null;
  let resultSubtitleEl = null;
  let resultFavoriteBtn = null;
  let resultDeleteBtn = null;
  let resultDeleteLabelEl = null;

  // Page 5 Fullscreen Viewer Elements
  let viewerModalEl = null;
  let viewerCounterEl = null;
  let viewerImgEl = null;
  let viewerPrevBtn = null;
  let viewerNextBtn = null;
  let viewerFavBtn = null;
  let viewerFavLabelEl = null;
  let viewerDeleteBtn = null;
  let viewerDeleteLabelEl = null;
  let viewerFullscreenBtn = null;

  let isCameraLiveFn = () => false;
  let isCameraViewActiveFn = () => true;
  let isMirroredFn = () => true;
  let getLatestSmileScoreFn = () => 0;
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
  let isSelectMode = false;
  const selectedIds = new Set();
  let pendingConfirmIds = [];
  let isViewingSelectedPhoto = false;
  let isViewerOpen = false;
  let isViewerShortscreen = false;
  let searchQuery = '';
  let filterMode = 'all';
  let currentPage = 1;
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

  function playShutterSound() {
    if (isMuted) return;

    const ctx = unlockAudio();
    if (!ctx || ctx.state !== 'running') return;

    try {
      const now = ctx.currentTime;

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
    pendingConfirmIds = [];
    if (confirmDeleteModalEl) {
      confirmDeleteModalEl.hidden = true;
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
     5. FILTERING, RESULT PAGE, GALLERY GRID & PHOTO VIEWER RENDERING
     ------------------------------------------------------------------------ */

  function getSelectedCapture() {
    return captures.find((item) => item.id === selectedId) || null;
  }

  function getFilteredCaptures() {
    const q = searchQuery.trim().toLowerCase();
    return captures.filter((item) => {
      if (filterMode === 'favorites' && !item.isFavorite) return false;
      if (filterMode === 'auto' && item.source !== 'auto') return false;
      if (filterMode === 'manual' && item.source !== 'manual') return false;
      if (!q) return true;
      const haystack = `${item.timeLabel} ${item.source} ${item.smileScore}% ${item.isFavorite ? 'favourite favorite liked' : ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }

  function updateResultPage() {
    const selected = getSelectedCapture();
    if (!selected) return;

    if (resultPhotoImgEl) {
      resultPhotoImgEl.src = selected.objectUrl;
      resultPhotoImgEl.alt = `Captured selfie from ${selected.timeLabel} with ${selected.smileScore}% smile score`;
    }
    if (resultScoreValueEl) {
      resultScoreValueEl.textContent = `${selected.smileScore}%`;
    }
    const isHappy = selected.smileScore >= 50 || selected.source === 'auto';
    if (resultTitleEl) {
      resultTitleEl.textContent = isHappy ? 'Smile Detected Successfully!' : 'Photo Captured!';
    }
    if (resultSubtitleEl) {
      resultSubtitleEl.textContent = isHappy
        ? `This photo has a happy smile (${selected.smileScore}% score).`
        : `Captured at ${selected.timeLabel} · Smile score ${selected.smileScore}%.`;
    }
    if (resultFavoriteBtn) {
      const fav = Boolean(selected.isFavorite);
      resultFavoriteBtn.setAttribute('aria-pressed', String(fav));
      const glyphEl = resultFavoriteBtn.querySelector('.heart-glyph');
      if (glyphEl) glyphEl.textContent = fav ? '♥' : '♡';
    }
    if (resultDeleteBtn) {
      resultDeleteBtn.classList.remove('action-btn--danger-armed');
      if (resultDeleteLabelEl) {
        resultDeleteLabelEl.textContent = 'Delete';
      }
    }
  }

  function updatePhotoViewer() {
    if (!viewerModalEl) return;

    const list = getFilteredCaptures();
    const activeList = list.length > 0 ? list : captures;
    const selected = getSelectedCapture();
    const selectedIndex = selected ? activeList.findIndex((item) => item.id === selected.id) : -1;

    if (!isViewerOpen || !selected || selectedIndex < 0) {
      viewerModalEl.hidden = true;
      return;
    }

    viewerModalEl.hidden = false;
    viewerModalEl.classList.toggle('is-shortscreen', isViewerShortscreen);

    if (viewerCounterEl) {
      viewerCounterEl.textContent = `${selectedIndex + 1} / ${activeList.length}`;
    }
    if (viewerImgEl) {
      viewerImgEl.src = selected.objectUrl;
      viewerImgEl.alt = `Captured selfie ${selectedIndex + 1} of ${activeList.length} from ${selected.timeLabel}`;
    }
    if (viewerPrevBtn) {
      viewerPrevBtn.disabled = selectedIndex <= 0;
    }
    if (viewerNextBtn) {
      viewerNextBtn.disabled = selectedIndex >= activeList.length - 1;
    }
    if (viewerFavBtn) {
      const fav = Boolean(selected.isFavorite);
      viewerFavBtn.setAttribute('aria-pressed', String(fav));
      const glyph = viewerFavBtn.querySelector('.viewer-bar-glyph');
      if (glyph) glyph.textContent = fav ? '♥' : '♡';
      if (viewerFavLabelEl) viewerFavLabelEl.textContent = fav ? 'Liked' : 'Like';
    }
    if (viewerDeleteBtn) {
      viewerDeleteBtn.classList.remove('action-btn--danger-armed');
      if (viewerDeleteLabelEl) {
        viewerDeleteLabelEl.textContent = 'Delete';
      }
    }
  }

  function updateLargePreview() {
    updateResultPage();
    updatePhotoViewer();

    if (!previewEl || !capturedPreviewImgEl) return;
    capturedPreviewImgEl.hidden = true;
    capturedPreviewImgEl.removeAttribute('src');
    previewEl.classList.remove('is-viewing-photo');
    if (savedPhotoBannerEl) savedPhotoBannerEl.hidden = true;
    if (photoNavControlsEl) photoNavControlsEl.hidden = true;
  }

  function updateActionButtons() {
    const hasPhotos = captures.length > 0;
    const selected = getSelectedCapture();
    const validIds = new Set(captures.map((c) => c.id));
    for (const id of [...selectedIds]) {
      if (!validIds.has(id)) selectedIds.delete(id);
    }
    if (!hasPhotos) {
      isSelectMode = false;
      selectedIds.clear();
    }

    if (gallerySectionEl) {
      gallerySectionEl.classList.toggle('is-selecting', isSelectMode);
    }

    if (galleryCountEl) {
      galleryCountEl.textContent = `${captures.length} ${captures.length === 1 ? 'photo' : 'photos'}`;
    }

    if (gallerySelectBtn) {
      gallerySelectBtn.disabled = !hasPhotos;
      gallerySelectBtn.setAttribute('aria-pressed', String(isSelectMode));
      const labelSpan = gallerySelectBtn.querySelector('span');
      if (labelSpan) labelSpan.textContent = isSelectMode ? 'Done' : 'Select';
    }

    if (galleryBulkBarEl) {
      galleryBulkBarEl.hidden = !isSelectMode;
    }

    if (gallerySelectedCountEl) {
      gallerySelectedCountEl.textContent = `${selectedIds.size} selected`;
    }

    if (gallerySelectAllBtn) {
      const filtered = getFilteredCaptures();
      const allFilteredSelected =
        filtered.length > 0 && filtered.every((item) => selectedIds.has(item.id));
      gallerySelectAllBtn.disabled = filtered.length === 0;
      gallerySelectAllBtn.textContent = allFilteredSelected ? 'Deselect All' : 'Select All';
    }

    if (galleryDeleteSelectedBtn) {
      galleryDeleteSelectedBtn.disabled = selectedIds.size === 0;
      galleryDeleteSelectedBtn.textContent =
        selectedIds.size > 0 ? `Delete Selected (${selectedIds.size})` : 'Delete Selected';
    }

    if (downloadBtn) {
      downloadBtn.disabled = !selected;
    }

    if (deleteSelectedBtn) {
      deleteSelectedBtn.disabled = !selected;
      deleteSelectedBtn.classList.remove('action-btn--danger-armed');
      if (deleteSelectedLabelEl) {
        deleteSelectedLabelEl.textContent = 'Delete';
      }
    }

    if (viewGalleryBtn) {
      viewGalleryBtn.disabled = !hasPhotos;
    }
  }

  function renderPagination(totalPages) {
    if (!galleryPaginationEl) return;
    galleryPaginationEl.innerHTML = '';

    if (totalPages <= 1) {
      galleryPaginationEl.hidden = true;
      return;
    }

    galleryPaginationEl.hidden = false;

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'page-btn';
    prevBtn.textContent = '‹';
    prevBtn.disabled = currentPage <= 1;
    prevBtn.setAttribute('aria-label', 'Previous gallery page');
    prevBtn.addEventListener('click', () => {
      if (currentPage > 1) {
        currentPage -= 1;
        renderGallery();
      }
    });
    galleryPaginationEl.appendChild(prevBtn);

    for (let p = 1; p <= totalPages; p += 1) {
      const numBtn = document.createElement('button');
      numBtn.type = 'button';
      numBtn.className = `page-btn${p === currentPage ? ' page-btn--active' : ''}`;
      numBtn.textContent = String(p);
      numBtn.setAttribute('aria-current', p === currentPage ? 'page' : 'false');
      numBtn.addEventListener('click', () => {
        currentPage = p;
        renderGallery();
      });
      galleryPaginationEl.appendChild(numBtn);
    }

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'page-btn';
    nextBtn.textContent = '›';
    nextBtn.disabled = currentPage >= totalPages;
    nextBtn.setAttribute('aria-label', 'Next gallery page');
    nextBtn.addEventListener('click', () => {
      if (currentPage < totalPages) {
        currentPage += 1;
        renderGallery();
      }
    });
    galleryPaginationEl.appendChild(nextBtn);
  }

  function renderGallery() {
    if (!galleryStripEl) return;

    galleryStripEl.innerHTML = '';
    const filtered = getFilteredCaptures();

    if (captures.length === 0) {
      const emptyEl = document.createElement('p');
      emptyEl.className = 'gallery-empty';
      emptyEl.textContent = 'No captures yet. Open Camera Studio and smile or press the shutter button.';
      galleryStripEl.appendChild(emptyEl);
      renderPagination(0);
      updateActionButtons();
      updateLargePreview();
      return;
    }

    if (filtered.length === 0) {
      const emptyEl = document.createElement('p');
      emptyEl.className = 'gallery-empty';
      emptyEl.textContent = 'No matching photos found for this filter.';
      galleryStripEl.appendChild(emptyEl);
      renderPagination(0);
      updateActionButtons();
      updateLargePreview();
      return;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
    if (currentPage > totalPages) currentPage = totalPages;
    const startIdx = (currentPage - 1) * ITEMS_PER_PAGE;
    const pageItems = filtered.slice(startIdx, startIdx + ITEMS_PER_PAGE);

    pageItems.forEach((item) => {
      const isSelected = item.id === selectedId;
      const isMultiSelected = selectedIds.has(item.id);

      const card = document.createElement('article');
      card.className = `thumb-card${isSelected ? ' thumb-card--selected' : ''}${
        isMultiSelected ? ' thumb-card--multi-selected' : ''
      }`;
      card.setAttribute('role', 'listitem');
      card.dataset.captureId = String(item.id);

      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = 'thumb-select-btn';
      selectBtn.setAttribute(
        'aria-label',
        isSelectMode
          ? `${isMultiSelected ? 'Deselect' : 'Select'} selfie from ${item.timeLabel}`
          : `Open selfie from ${item.timeLabel} (${item.smileScore}% smile score${item.isFavorite ? ', favourited' : ''})`
      );
      selectBtn.addEventListener('click', () => {
        if (isSelectMode) {
          toggleMultiSelectCapture(item.id);
        } else {
          openPhotoViewer(item.id);
        }
      });

      const visual = document.createElement('div');
      visual.className = 'thumb-visual';

      const img = document.createElement('img');
      img.className = 'thumb-img';
      img.src = item.objectUrl;
      img.alt = `Captured selfie (${item.timeLabel})`;
      visual.appendChild(img);

      // Small heart at top-left corner ONLY when marked as favourite (Row 2 Page 1 spec)
      if (item.isFavorite) {
        const favBadge = document.createElement('span');
        favBadge.className = 'thumb-fav-badge';
        favBadge.title = 'Favourite photo';
        favBadge.setAttribute('aria-hidden', 'true');
        favBadge.textContent = '♥';
        visual.appendChild(favBadge);
      }

      const timeEl = document.createElement('span');
      timeEl.className = 'thumb-time';
      timeEl.textContent = item.timeLabel;
      visual.appendChild(timeEl);

      if (typeof item.smileScore === 'number' && item.smileScore > 0) {
        const scoreEl = document.createElement('span');
        scoreEl.className = 'thumb-score-pill';
        scoreEl.textContent = `${item.smileScore}%`;
        visual.appendChild(scoreEl);
      }

      selectBtn.appendChild(visual);

      // Multi-select checkbox (always active on hover or in Select mode)
      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'thumb-check-btn';
      checkBtn.setAttribute('role', 'checkbox');
      checkBtn.setAttribute('aria-checked', String(isMultiSelected));
      checkBtn.setAttribute('aria-label', `Select photo from ${item.timeLabel}`);
      checkBtn.textContent = isMultiSelected ? '✓' : '';
      checkBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        if (!isSelectMode) isSelectMode = true;
        toggleMultiSelectCapture(item.id);
      });

      // Single-click delete button -> immediately opens permanent confirmation dialog
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'thumb-delete-btn';
      delBtn.setAttribute('aria-label', `Delete capture from ${item.timeLabel}`);
      delBtn.title = 'Delete photo permanently';

      const delVisual = document.createElement('span');
      delVisual.className = 'thumb-delete-visual';
      delVisual.setAttribute('aria-hidden', 'true');
      delVisual.textContent = '×';
      delBtn.appendChild(delVisual);

      delBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        requestDeleteCapture(item.id);
      });

      card.appendChild(selectBtn);
      card.appendChild(checkBtn);
      card.appendChild(delBtn);
      galleryStripEl.appendChild(card);
    });

    renderPagination(totalPages);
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
      const rawScore = Number(getLatestSmileScoreFn());
      const smileScore =
        Number.isFinite(rawScore) && rawScore > 0
          ? Math.min(100, Math.round(rawScore))
          : source === 'auto'
            ? 96
            : 0;

      const entry = {
        id: nextPhotoId++,
        objectUrl,
        blob,
        filename: buildFilename(now),
        timeLabel: formatTimeLabel(now),
        createdAt: now.getTime(),
        source,
        smileScore,
        isFavorite: false,
      };

      captures.unshift(entry);
      selectedId = entry.id;
      currentPage = 1;
      isViewingSelectedPhoto = false;
      isViewerOpen = false;
      clearPendingDeleteConfirm();

      if (source === 'manual') {
        lastTriggerReason = 'Manual shutter clicked';
      }

      triggerShutterFlash();
      playShutterSound();
      renderGallery();
      notifyFeedback('captured', 'Photo captured!', { entry, source });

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
      const counterCleared =
        requiredHoldMs > 0
          ? smileHoldElapsedMs === 0
          : smileFrameCount <= Math.max(0, requiredFrames - 2);
      if (state === STATES.IDLE || state === STATES.CAMERA_READY || (!isSmilingNow && counterCleared)) {
        hasCapturedCurrentSmile = false;
      }
      lastTriggerReason =
        state === STATES.IDLE
          ? 'Idle — camera stopped'
          : state === STATES.SMILE_DETECTED
            ? requiredHoldMs > 0
              ? `Holding smile (${(smileHoldElapsedMs / 1000).toFixed(1)}s / ${(requiredHoldMs / 1000).toFixed(1)}s)`
              : `Counting smile frames (${smileFrameCount}/${requiredFrames})`
            : `Waiting for smile (${state})`;
      return;
    }

    if (!autoSmileEnabled) {
      lastTriggerReason = 'Blocked: Auto-Smile is off';
      return;
    }

    if (!isCameraViewActiveFn() || isViewerOpen || isViewingSelectedPhoto) {
      lastTriggerReason = 'Paused while outside camera view';
      return;
    }

    if (hasCapturedCurrentSmile) {
      lastTriggerReason = 'Blocked: current smile already captured';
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
    lastTriggerReason = 'Auto-captured: SMILE_LOCKED';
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
     7. GALLERY ACTIONS, FAVOURITES, SHARE & PHOTO VIEWER (PAGES 3, 4, 5)
     ------------------------------------------------------------------------ */

  function selectCapture(id, openViewer = false) {
    const exists = captures.some((item) => item.id === id);
    if (!exists) return;

    selectedId = id;
    if (openViewer) {
      isViewerOpen = true;
    }
    clearPendingDeleteConfirm();
    renderGallery();
  }

  function openPhotoViewer(id) {
    const targetId = id || selectedId || captures[0]?.id;
    if (!targetId) return;
    selectedId = targetId;
    isViewerOpen = true;
    isViewerShortscreen = false;
    clearPendingDeleteConfirm();
    renderGallery();
  }

  function closePhotoViewer() {
    if (!isViewerOpen) return;
    isViewerOpen = false;
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      document.exitFullscreen().catch(() => {});
    }
    updatePhotoViewer();
  }

  function toggleViewerFullscreen() {
    if (!viewerModalEl) return;
    if (!document.fullscreenElement && typeof viewerModalEl.requestFullscreen === 'function') {
      isViewerShortscreen = false;
      viewerModalEl.requestFullscreen().catch(() => {
        isViewerShortscreen = !isViewerShortscreen;
        updatePhotoViewer();
      });
    } else if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      document.exitFullscreen().catch(() => {});
    } else {
      isViewerShortscreen = !isViewerShortscreen;
    }
    updatePhotoViewer();
  }

  function selectPreviousCapture() {
    const list = getFilteredCaptures();
    const activeList = list.length > 0 ? list : captures;
    if (activeList.length === 0) return false;
    const currentIndex = activeList.findIndex((item) => item.id === selectedId);
    if (currentIndex <= 0) return false;
    const target = activeList[currentIndex - 1];
    selectCapture(target.id, isViewerOpen);
    notifyFeedback('navigated', `Viewing photo ${currentIndex} of ${activeList.length}.`);
    return true;
  }

  function selectNextCapture() {
    const list = getFilteredCaptures();
    const activeList = list.length > 0 ? list : captures;
    if (activeList.length === 0) return false;
    const currentIndex = activeList.findIndex((item) => item.id === selectedId);
    if (currentIndex < 0 || currentIndex >= activeList.length - 1) return false;
    const target = activeList[currentIndex + 1];
    selectCapture(target.id, isViewerOpen);
    notifyFeedback('navigated', `Viewing photo ${currentIndex + 2} of ${activeList.length}.`);
    return true;
  }

  function toggleFavorite(id = selectedId) {
    const target = captures.find((item) => item.id === id);
    if (!target) return false;
    target.isFavorite = !target.isFavorite;
    renderGallery();
    notifyFeedback(
      'favorite',
      target.isFavorite ? 'Added photo to Favourites.' : 'Removed photo from Favourites.',
      { item: target }
    );
    return target.isFavorite;
  }

  async function shareSelected(id = selectedId) {
    const target = captures.find((item) => item.id === id) || getSelectedCapture();
    if (!target) {
      notifyFeedback('no-selection', 'Select or capture a photo first.');
      return false;
    }

    try {
      const file =
        typeof File === 'function' && target.blob
          ? new File([target.blob], target.filename, { type: 'image/png' })
          : null;
      if (navigator.share && file && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({
          title: 'Smile Detection Selfie',
          text: `Smile Score: ${target.smileScore}%`,
          files: [file],
        });
        notifyFeedback('shared', 'Shared photo successfully.');
        return true;
      }
      if (navigator.share) {
        await navigator.share({
          title: 'Smile Detection Selfie',
          text: `Captured with Smile Detection (${target.smileScore}% smile score)!`,
        });
        notifyFeedback('shared', 'Shared photo details.');
        return true;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return false;
    }

    // Offline desktop fallback when navigator.share isn't available
    downloadSelected();
    notifyFeedback('shared', 'Browser sharing unavailable — downloaded image instead.');
    return true;
  }

  function retakePhoto() {
    isViewingSelectedPhoto = false;
    isViewerOpen = false;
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

    openPhotoViewer(selectedId);
  }

  function toggleSelectMode(force) {
    if (captures.length === 0) {
      isSelectMode = false;
      selectedIds.clear();
    } else {
      isSelectMode = typeof force === 'boolean' ? force : !isSelectMode;
      if (!isSelectMode) {
        selectedIds.clear();
      }
    }
    renderGallery();
  }

  function toggleMultiSelectCapture(id) {
    if (!captures.some((item) => item.id === id)) return;
    if (selectedIds.has(id)) {
      selectedIds.delete(id);
    } else {
      selectedIds.add(id);
    }
    renderGallery();
  }

  function toggleSelectAllFiltered() {
    const filtered = getFilteredCaptures();
    if (filtered.length === 0) return;
    const allSelected = filtered.every((item) => selectedIds.has(item.id));
    if (allSelected) {
      filtered.forEach((item) => selectedIds.delete(item.id));
    } else {
      filtered.forEach((item) => selectedIds.add(item.id));
    }
    renderGallery();
  }

  function openConfirmDeleteDialog(ids) {
    const validIds = (Array.isArray(ids) ? ids : [ids]).filter((id) =>
      captures.some((item) => item.id === id)
    );
    if (validIds.length === 0) {
      notifyFeedback('no-selection', 'Select at least one photo to delete.');
      return;
    }

    pendingConfirmIds = validIds;
    const count = validIds.length;
    if (confirmDeleteTitleEl) {
      confirmDeleteTitleEl.textContent =
        count === 1 ? 'Delete Photo?' : `Delete ${count} Photos?`;
    }
    if (confirmDeleteDescEl) {
      confirmDeleteDescEl.textContent =
        count === 1
          ? 'Are you sure you want to permanently delete this photo? This action cannot be undone.'
          : `Are you sure you want to permanently delete these ${count} selected photos? This action cannot be undone.`;
    }
    if (confirmDeleteModalEl) {
      confirmDeleteModalEl.hidden = false;
      confirmDeleteCancelBtn?.focus?.();
    } else {
      // Headless fallback if modal DOM not wired
      confirmDeletePending();
    }
  }

  function cancelDeleteDialog() {
    clearPendingDeleteConfirm();
  }

  function confirmDeletePending() {
    if (!pendingConfirmIds.length) return;
    const idsToRemove = new Set(pendingConfirmIds);
    clearPendingDeleteConfirm();

    const kept = [];
    let removedCount = 0;
    captures.forEach((item) => {
      if (idsToRemove.has(item.id)) {
        revokeItemUrl(item);
        selectedIds.delete(item.id);
        removedCount += 1;
      } else {
        kept.push(item);
      }
    });

    if (removedCount === 0) return;
    captures = kept;

    if (selectedIds.size === 0 && captures.length === 0) {
      isSelectMode = false;
    }

    if (selectedId && idsToRemove.has(selectedId)) {
      selectedId = captures[0]?.id ?? null;
      if (!selectedId) {
        isViewingSelectedPhoto = false;
        isViewerOpen = false;
      }
    }

    renderGallery();
    notifyFeedback(
      'deleted',
      removedCount === 1
        ? 'Photo permanently deleted.'
        : `${removedCount} photos permanently deleted.`,
      { count: removedCount }
    );
  }

  function requestDeleteSelected() {
    if (isSelectMode && selectedIds.size > 0) {
      openConfirmDeleteDialog([...selectedIds]);
      return;
    }
    const selected = getSelectedCapture();
    if (!selected) {
      notifyFeedback('no-selection', 'Select or capture a photo first.');
      return;
    }
    openConfirmDeleteDialog([selected.id]);
  }

  function requestDeleteCapture(id) {
    openConfirmDeleteDialog([id]);
  }

  function requestDeleteMultiple(ids) {
    openConfirmDeleteDialog(ids);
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
    selectedIds.clear();
    isSelectMode = false;
    selectedId = null;
    isViewingSelectedPhoto = false;
    isViewerOpen = false;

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
    gallerySearchInputEl = options.gallerySearchInput || null;
    galleryFilterSelectEl = options.galleryFilterSelect || null;
    galleryPaginationEl = options.galleryPagination || null;
    gallerySelectBtn = options.gallerySelectBtn || null;
    galleryBulkBarEl = options.galleryBulkBar || null;
    gallerySelectedCountEl = options.gallerySelectedCount || null;
    gallerySelectAllBtn = options.gallerySelectAllBtn || null;
    galleryDeleteSelectedBtn = options.galleryDeleteSelectedBtn || null;

    downloadBtn = options.downloadBtn || null;
    deleteSelectedBtn = options.deleteSelectedBtn || null;
    deleteSelectedLabelEl = options.deleteSelectedLabel || null;
    savedPhotoBannerEl = options.savedPhotoBanner || null;
    savedPhotoLabelEl = options.savedPhotoLabel || null;
    photoNavControlsEl = options.photoNavControls || null;
    prevPhotoBtn = options.prevPhotoBtn || null;
    nextPhotoBtn = options.nextPhotoBtn || null;
    retakeBtn = options.retakeBtn || null;
    viewGalleryBtn = options.viewGalleryBtn || null;

    confirmDeleteModalEl = options.confirmDeleteModal || null;
    confirmDeleteTitleEl = options.confirmDeleteTitle || null;
    confirmDeleteDescEl = options.confirmDeleteDesc || null;
    confirmDeleteCancelBtn = options.confirmDeleteCancelBtn || null;
    confirmDeleteOkBtn = options.confirmDeleteOkBtn || null;

    resultPhotoImgEl = options.resultPhotoImg || null;
    resultScoreValueEl = options.resultScoreValue || null;
    resultTitleEl = options.resultTitle || null;
    resultSubtitleEl = options.resultSubtitle || null;
    resultFavoriteBtn = options.resultFavoriteBtn || null;
    resultDeleteBtn = options.resultDeleteBtn || null;
    resultDeleteLabelEl = options.resultDeleteLabel || null;

    viewerModalEl = options.viewerModal || null;
    viewerCounterEl = options.viewerCounter || null;
    viewerImgEl = options.viewerImg || null;
    viewerPrevBtn = options.viewerPrevBtn || null;
    viewerNextBtn = options.viewerNextBtn || null;
    viewerFavBtn = options.viewerFavBtn || null;
    viewerFavLabelEl = options.viewerFavLabel || null;
    viewerDeleteBtn = options.viewerDeleteBtn || null;
    viewerDeleteLabelEl = options.viewerDeleteLabel || null;
    viewerFullscreenBtn = options.viewerFullscreenBtn || null;

    isCameraLiveFn = typeof options.isCameraLive === 'function' ? options.isCameraLive : () => false;
    isCameraViewActiveFn =
      typeof options.isCameraViewActive === 'function' ? options.isCameraViewActive : () => true;
    isMirroredFn = typeof options.isMirrored === 'function' ? options.isMirrored : () => true;
    getLatestSmileScoreFn =
      typeof options.getLatestSmileScore === 'function' ? options.getLatestSmileScore : () => 0;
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

    if (gallerySearchInputEl && !gallerySearchInputEl.dataset.bound) {
      gallerySearchInputEl.dataset.bound = '1';
      gallerySearchInputEl.addEventListener('input', (e) => {
        searchQuery = e.target.value || '';
        currentPage = 1;
        renderGallery();
      });
    }

    if (galleryFilterSelectEl && !galleryFilterSelectEl.dataset.bound) {
      galleryFilterSelectEl.dataset.bound = '1';
      galleryFilterSelectEl.addEventListener('change', (e) => {
        filterMode = e.target.value || 'all';
        currentPage = 1;
        renderGallery();
      });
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
    openPhotoViewer,
    closePhotoViewer,
    toggleViewerFullscreen,
    selectPreviousCapture,
    selectNextCapture,
    toggleFavorite,
    shareSelected,
    retakePhoto,
    viewGallery,
    requestDeleteCapture,
    requestDeleteSelected,
    requestDeleteMultiple,
    confirmDeletePending,
    cancelDeleteDialog,
    toggleSelectMode,
    toggleMultiSelectCapture,
    toggleSelectAllFiltered,
    downloadSelected,
    setAutoSmileEnabled,
    getState: () => ({
      count: captures.length,
      selectedId,
      isSelectMode,
      selectedIds: [...selectedIds],
      pendingConfirmCount: pendingConfirmIds.length,
      isViewingSelectedPhoto: isViewerOpen || isViewingSelectedPhoto,
      isViewerOpen,
      autoSmileEnabled,
      isMuted,
      lastTriggerReason,
      captures: captures.map((c) => ({
        id: c.id,
        filename: c.filename,
        timeLabel: c.timeLabel,
        source: c.source,
        smileScore: c.smileScore,
        isFavorite: c.isFavorite,
      })),
    }),
    dispose,
  };
})();
