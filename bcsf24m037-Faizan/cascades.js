/**
 * Smile Capture — Stage 3: OpenCV.js & Haar Cascade Classifier Loader
 *
 * Responsible for:
 *  - Loading the official OpenCV.js distribution once without duplicate loads.
 *  - Waiting until the OpenCV WASM runtime is fully initialized.
 *  - Fetching haarcascade_frontalface_default.xml and haarcascade_smile.xml.
 *  - Registering both XML files in OpenCV's virtual filesystem (FS_createDataFile).
 *  - Creating and verifying cv.CascadeClassifier instances.
 *  - Exposing clear initialization status and resource cleanup helpers.
 */

(() => {
  'use strict';

  const OPENCV_SCRIPT_URL = 'models/opencv.js';
  const CASCADE_PATHS = {
    face: {
      virtualFile: 'haarcascade_frontalface_default.xml',
      url: 'models/haarcascade_frontalface_default.xml',
    },
    smile: {
      virtualFile: 'haarcascade_smile.xml',
      url: 'models/haarcascade_smile.xml',
    },
  };

  const AI_MODEL_PATHS = {
    yunet: {
      virtualFile: 'face_detection_yunet_2023mar.onnx',
      url: 'models/face_detection_yunet_2023mar.onnx',
    },
    fer: {
      virtualFile: 'facial_expression_recognition_mobilefacenet_2022july.onnx',
      url: 'models/facial_expression_recognition_mobilefacenet_2022july.onnx',
    },
  };

  let cvInstance = null;
  let faceClassifier = null;
  let smileClassifier = null;
  let yunetDetector = null;
  let ferNet = null;
  let workerInstance = null;
  let ferWorkerInstance = null;
  const ferWorkerPool = [];
  let workerMode = false;

  let openCVPromise = null;
  let initAllPromise = null;
  let initialized = false;
  let aiInitialized = false;

  function isWorkerSupported() {
    const spec = window.SPEC_SHEET || {};
    if (spec.useWorker === false) return false;
    if (typeof Worker !== 'function') return false;
    if (typeof window !== 'undefined' && window.location?.protocol === 'file:') return false;
    return true;
  }

  /**
   * Returns true once OpenCV.js runtime and core constructors are available.
   */
  function isOpenCVReady() {
    if (workerMode && workerInstance) return true;
    return Boolean(
      cvInstance &&
        typeof cvInstance.Mat === 'function' &&
        typeof cvInstance.CascadeClassifier === 'function' &&
        typeof cvInstance.FS_createDataFile === 'function'
    );
  }

  /**
   * Returns true when detection engine (worker or main-thread classifiers) is ready.
   */
  function areClassifiersReady() {
    if (workerMode && workerInstance && initialized) return true;
    return Boolean(
      initialized &&
        isOpenCVReady() &&
        faceClassifier &&
        !faceClassifier.empty() &&
        smileClassifier &&
        !smileClassifier.empty()
    );
  }

  /**
   * Returns true when AI detection models (YuNet, plus MobileFaceNet if enabled) are loaded.
   */
  function areAiModelsReady() {
    if (workerMode && workerInstance) {
      return Boolean(aiInitialized);
    }
    const needFer = Boolean(window.SPEC_SHEET?.useAiExpressionModel);
    return Boolean(
      aiInitialized &&
        isOpenCVReady() &&
        yunetDetector &&
        (!needFer || ferNet)
    );
  }

  /**
   * Resolves the global window.cv object whether OpenCV.js exports a real Promise
   * or a classic Emscripten Module with onRuntimeInitialized.
   * Note: Emscripten's Module defines a non-standard .then() method that returns
   * itself; calling await/Promise.resolve on it causes an infinite microtask loop,
   * so we check `instanceof Promise` and use `onRuntimeInitialized` instead.
   */
  async function waitForCvRuntime() {
    let candidate = window.cv;
    if (!candidate) {
      throw new Error('OpenCV global object was not found after script load.');
    }

    // Only await if it is genuinely a native Promise instance
    if (candidate instanceof Promise) {
      candidate = await candidate;
      window.cv = candidate;
    }

    // Remove Emscripten's pseudo-thenable so async functions never unwrap `cv` infinitely
    if (candidate && typeof candidate.then === 'function' && !(candidate instanceof Promise)) {
      delete candidate.then;
    }

    if (candidate.Mat && candidate.CascadeClassifier) {
      return candidate;
    }

    await new Promise((resolve, reject) => {
      const timeoutId = window.setTimeout(() => {
        reject(new Error('OpenCV runtime initialization timed out.'));
      }, 25000);

      const previousCallback = candidate.onRuntimeInitialized;
      candidate.onRuntimeInitialized = () => {
        window.clearTimeout(timeoutId);
        if (typeof previousCallback === 'function') {
          previousCallback();
        }
        // Ensure pseudo-thenable is removed after runtime init too
        if (typeof candidate.then === 'function' && !(candidate instanceof Promise)) {
          delete candidate.then;
        }
        resolve();
      };
    });

    return candidate;
  }

  /**
   * Loads OpenCV.js once and prevents duplicate <script> injections.
   */
  function loadOpenCV() {
    if (isOpenCVReady()) {
      return Promise.resolve();
    }

    if (openCVPromise) {
      return openCVPromise;
    }

    openCVPromise = new Promise((resolve, reject) => {
      const finishInit = () => {
        waitForCvRuntime()
          .then((cv) => {
            cvInstance = cv;
            resolve();
          })
          .catch((err) => {
            openCVPromise = null;
            reject(err);
          });
      };

      // If OpenCV was already included via a script tag or global object
      if (window.cv) {
        finishInit();
        return;
      }

      const existingScript = document.querySelector('script[data-opencv-loader="true"]');
      if (existingScript) {
        existingScript.addEventListener('load', finishInit);
        existingScript.addEventListener('error', () => {
          openCVPromise = null;
          reject(new Error('Failed to load OpenCV.js script.'));
        });
        return;
      }

      const script = document.createElement('script');
      script.src = OPENCV_SCRIPT_URL;
      script.async = true;
      script.dataset.opencvLoader = 'true';

      script.addEventListener('load', finishInit);

      script.addEventListener('error', () => {
        script.remove();
        openCVPromise = null;
        reject(new Error('Unable to load OpenCV.js from models/opencv.js.'));
      });

      document.head.appendChild(script);
    });

    return openCVPromise;
  }

  /**
   * Fetches a Haar Cascade XML file, validates its XML payload, and writes it
   * into OpenCV's virtual filesystem via cv.FS_createDataFile().
   */
  async function loadXmlIntoVirtualFS(cv, virtualFile, url) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`Missing or inaccessible cascade file: ${virtualFile} (HTTP ${response.status}).`);
    }

    const buffer = await response.arrayBuffer();
    if (!buffer || buffer.byteLength === 0) {
      throw new Error(`Cascade file is empty: ${virtualFile}.`);
    }

    const bytes = new Uint8Array(buffer);
    const headerSample = new TextDecoder('utf-8').decode(bytes.subarray(0, 512));
    if (!headerSample.includes('<?xml') && !headerSample.includes('<opencv_storage>')) {
      throw new Error(`Invalid Haar Cascade XML format in ${virtualFile}.`);
    }

    // Remove stale virtual file if re-initializing after a previous failure
    try {
      cv.FS_unlink(`/${virtualFile}`);
    } catch {
      // File did not exist in VFS yet
    }

    cv.FS_createDataFile('/', virtualFile, bytes, true, false, false);
  }

  /**
   * Fetches an ONNX binary file and writes it into OpenCV's virtual filesystem.
   */
  async function loadBinaryIntoVirtualFS(cv, virtualFile, url) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`Missing or inaccessible model file: ${virtualFile} (HTTP ${response.status}).`);
    }

    const buffer = await response.arrayBuffer();
    if (!buffer || buffer.byteLength === 0) {
      throw new Error(`Model file is empty: ${virtualFile}.`);
    }

    const bytes = new Uint8Array(buffer);

    try {
      cv.FS_unlink(`/${virtualFile}`);
    } catch {
      // File did not exist in VFS yet
    }

    cv.FS_createDataFile('/', virtualFile, bytes, true, false, false);
  }

  /**
   * Loads and verifies a single cv.CascadeClassifier from XML.
   */
  async function loadSingleClassifier(key) {
    if (!isOpenCVReady()) {
      throw new Error('OpenCV.js is not initialized yet.');
    }

    const spec = CASCADE_PATHS[key];
    if (!spec) {
      throw new Error(`Unknown classifier key: ${key}`);
    }

    await loadXmlIntoVirtualFS(cvInstance, spec.virtualFile, spec.url);

    const classifier = new cvInstance.CascadeClassifier();
    const loaded = classifier.load(spec.virtualFile);

    if (!loaded || classifier.empty()) {
      classifier.delete();
      throw new Error(`OpenCV failed to parse classifier: ${spec.virtualFile}.`);
    }

    return classifier;
  }

  /**
   * Loads the frontal face cascade once and caches the verified instance.
   */
  async function loadFaceCascade() {
    if (faceClassifier && !faceClassifier.empty()) {
      return faceClassifier;
    }
    if (faceClassifier) {
      faceClassifier.delete();
      faceClassifier = null;
    }
    faceClassifier = await loadSingleClassifier('face');
    return faceClassifier;
  }

  /**
   * Loads the smile cascade once and caches the verified instance.
   */
  async function loadSmileCascade() {
    if (smileClassifier && !smileClassifier.empty()) {
      return smileClassifier;
    }
    if (smileClassifier) {
      smileClassifier.delete();
      smileClassifier = null;
    }
    smileClassifier = await loadSingleClassifier('smile');
    return smileClassifier;
  }

  /**
   * Loads YuNet face detector + MobileFaceNet expression recognition ONNX models.
   */
  async function loadAiModels() {
    if (areAiModelsReady()) {
      return { yunetDetector, ferNet };
    }
    if (!isOpenCVReady()) {
      throw new Error('OpenCV.js is not initialized yet.');
    }
    if (
      typeof cvInstance.FaceDetectorYN !== 'function' ||
      typeof cvInstance.readNetFromONNX !== 'function'
    ) {
      throw new Error('Current OpenCV.js build does not expose FaceDetectorYN / readNetFromONNX.');
    }

    const spec = window.SPEC_SHEET || {};
    const scoreThresh = typeof spec.yunetScoreThreshold === 'number' ? spec.yunetScoreThreshold : 0.72;
    const nmsThresh = typeof spec.yunetNmsThreshold === 'number' ? spec.yunetNmsThreshold : 0.30;
    const topK = typeof spec.yunetTopK === 'number' ? spec.yunetTopK : 5000;
    const loadFer = Boolean(spec.useAiExpressionModel);

    const loads = [
      loadBinaryIntoVirtualFS(cvInstance, AI_MODEL_PATHS.yunet.virtualFile, AI_MODEL_PATHS.yunet.url),
    ];
    if (loadFer) {
      loads.push(loadBinaryIntoVirtualFS(cvInstance, AI_MODEL_PATHS.fer.virtualFile, AI_MODEL_PATHS.fer.url));
    }
    await Promise.all(loads);

    if (yunetDetector) {
      yunetDetector.delete();
      yunetDetector = null;
    }
    if (ferNet) {
      ferNet.delete();
      ferNet = null;
    }

    if (typeof cvInstance.FaceDetectorYN === 'function') {
      yunetDetector = new cvInstance.FaceDetectorYN(
        `/${AI_MODEL_PATHS.yunet.virtualFile}`,
        '',
        new cvInstance.Size(288, 288),
        scoreThresh,
        nmsThresh,
        topK
      );
    }

    if (loadFer && typeof cvInstance.readNetFromONNX === 'function') {
      ferNet = cvInstance.readNetFromONNX(`/${AI_MODEL_PATHS.fer.virtualFile}`);
      if (typeof ferNet.setPreferableBackend === 'function' && typeof cvInstance.DNN_BACKEND_OPENCV === 'number') {
        ferNet.setPreferableBackend(cvInstance.DNN_BACKEND_OPENCV);
      }
      if (typeof ferNet.setPreferableTarget === 'function' && typeof cvInstance.DNN_TARGET_CPU === 'number') {
        ferNet.setPreferableTarget(cvInstance.DNN_TARGET_CPU);
      }
    }

    aiInitialized = Boolean(yunetDetector);
    return { yunetDetector, ferNet };
  }

  function spawnFerWorker() {
    return new Promise((resolve) => {
      let ferWorker;
      try {
        ferWorker = new Worker('fer-worker.js');
      } catch (err) {
        console.warn('FER worker unavailable:', err);
        resolve(null);
        return;
      }

      const timeoutId = window.setTimeout(() => {
        ferWorker.terminate();
        resolve(null);
      }, 30000);

      const onMsg = (event) => {
        const msg = event.data;
        if (!msg || msg.type !== 'fer-init-status') return;
        window.clearTimeout(timeoutId);
        ferWorker.removeEventListener('message', onMsg);
        ferWorker.removeEventListener('error', onErr);
        if (msg.ready) {
          if (!workerMode) {
            ferWorker.terminate();
            resolve(null);
            return;
          }
          ferWorkerPool.push(ferWorker);
          if (!ferWorkerInstance) {
            ferWorkerInstance = ferWorker;
          }
          resolve(ferWorker);
        } else {
          ferWorker.terminate();
          resolve(null);
        }
      };

      const onErr = () => {
        window.clearTimeout(timeoutId);
        ferWorker.removeEventListener('message', onMsg);
        ferWorker.removeEventListener('error', onErr);
        ferWorker.terminate();
        resolve(null);
      };

      ferWorker.addEventListener('message', onMsg);
      ferWorker.addEventListener('error', onErr);
      ferWorker.postMessage({ type: 'init' });
    });
  }

  function warmExtraFerWorkers(targetCount) {
    const extra = Math.max(0, targetCount - 1);
    for (let i = 0; i < extra; i += 1) {
      spawnFerWorker();
    }
  }

  function initializeFerWorker() {
    return spawnFerWorker();
  }

  function initializeViaWorker(notify) {
    const trackerPromise = new Promise((resolve, reject) => {
      let worker;
      try {
        worker = new Worker('detection-worker.js');
      } catch (err) {
        reject(err);
        return;
      }

      const timeoutId = window.setTimeout(() => {
        worker.terminate();
        reject(new Error('Background OpenCV worker timed out.'));
      }, 30000);

      const handleMessage = (event) => {
        const msg = event.data;
        if (!msg || msg.type !== 'init-status') return;
        const payload = msg.payload || {};

        if (payload.step === 'ready') {
          window.clearTimeout(timeoutId);
          worker.removeEventListener('message', handleMessage);
          worker.removeEventListener('error', handleError);
          workerInstance = worker;
          workerMode = true;
          initialized = true;
          aiInitialized = Boolean(payload.aiReady);
          resolve(workerInstance);
        } else if (payload.step === 'failed') {
          window.clearTimeout(timeoutId);
          worker.removeEventListener('message', handleMessage);
          worker.removeEventListener('error', handleError);
          worker.terminate();
          reject(new Error(payload.detail || 'Worker initialization failed.'));
        } else {
          notify(payload);
        }
      };

      const handleError = (err) => {
        window.clearTimeout(timeoutId);
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
        worker.terminate();
        reject(new Error(err?.message || 'Background detection worker error.'));
      };

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);

      const spec = window.SPEC_SHEET || {};
      worker.postMessage({
        type: 'init',
        spec: {
          yunetScoreThreshold: spec.yunetScoreThreshold ?? 0.72,
          yunetNmsThreshold: spec.yunetNmsThreshold ?? 0.30,
          yunetTopK: spec.yunetTopK ?? 5000,
        },
      });
    });

    // Launch tracker and primary MobileFaceNet expression worker in parallel, then warm extra pool workers
    const ferPromise = initializeFerWorker();
    return Promise.all([trackerPromise, ferPromise]).then(([tracker, fer]) => {
      if (fer) {
        const poolTarget = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency >= 6) ? 3 : 2;
        warmExtraFerWorkers(poolTarget);
      }
      notify({
        step: 'ready',
        message: fer ? 'AI smile detector ready.' : 'Face tracker ready.',
        opencvReady: true,
        faceReady: true,
        smileReady: Boolean(fer),
        aiReady: true,
        progress: 100,
      });
      return { worker: tracker, ferWorker: fer };
    });
  }

  /**
   * Initializes OpenCV.js and both Haar Cascade classifiers in order,
   * reporting clear Stage 3 progress statuses via the optional callback.
   */
  async function initialize(onStatus) {
    if (areClassifiersReady()) {
      if (typeof onStatus === 'function') {
        onStatus({
          step: 'ready',
          message: 'Smile classifier ready.',
          opencvReady: true,
          faceReady: true,
          smileReady: true,
          progress: 100,
        });
      }
      return getClassifiers();
    }

    if (initAllPromise) {
      return initAllPromise;
    }

    const notify = (payload) => {
      if (typeof onStatus === 'function') {
        onStatus(payload);
      }
    };

    initAllPromise = (async () => {
      let opencvReady = false;
      let faceReady = false;
      let smileReady = false;

      if (isWorkerSupported()) {
        try {
          return await initializeViaWorker(notify);
        } catch (workerErr) {
          console.warn('Detection worker unavailable; falling back to main-thread OpenCV:', workerErr);
          workerMode = false;
          workerInstance = null;
        }
      }

      try {
        notify({
          step: 'opencv-loading',
          message: 'OpenCV loading...',
          opencvReady: false,
          faceReady: false,
          smileReady: false,
          progress: 20,
        });

        await loadOpenCV();
        opencvReady = true;

        notify({
          step: 'opencv-ready',
          message: 'OpenCV ready.',
          opencvReady: true,
          faceReady: false,
          smileReady: false,
          progress: 45,
        });

        notify({
          step: 'classifiers-loading',
          message: 'Loading classifiers...',
          opencvReady: true,
          faceReady: false,
          smileReady: false,
          progress: 60,
        });

        await loadFaceCascade();
        faceReady = true;

        notify({
          step: 'face-ready',
          message: 'Face classifier ready.',
          opencvReady: true,
          faceReady: true,
          smileReady: false,
          progress: 80,
        });

        await loadSmileCascade();
        smileReady = true;

        notify({
          step: 'ai-loading',
          message: 'Loading AI expression models...',
          opencvReady: true,
          faceReady: true,
          smileReady: true,
          progress: 90,
        });

        try {
          await loadAiModels();
        } catch (aiErr) {
          console.warn('AI ONNX models unavailable; falling back to Haar cascades:', aiErr);
          aiInitialized = false;
        }

        initialized = true;

        notify({
          step: 'ready',
          message: aiInitialized ? 'AI smile detector ready.' : 'Smile classifier ready.',
          opencvReady: true,
          faceReady: true,
          smileReady: true,
          aiReady: aiInitialized,
          progress: 100,
        });

        return getClassifiers();
      } catch (err) {
        initialized = false;
        initAllPromise = null;

        notify({
          step: 'failed',
          message: 'Initialization failed.',
          detail: err?.message || 'Unable to initialize OpenCV or Haar Cascades.',
          opencvReady,
          faceReady,
          smileReady,
          progress: 0,
        });

        throw err;
      }
    })();

    return initAllPromise;
  }

  /**
   * Returns active OpenCV instance and classifier handles when ready.
   */
  function getCV() {
    return isOpenCVReady() ? cvInstance : null;
  }

  function getClassifiers() {
    return {
      faceClassifier,
      smileClassifier,
      yunetDetector,
      ferNet,
    };
  }

  function getWorker() {
    return workerMode ? workerInstance : null;
  }

  function getFerWorker() {
    return workerMode ? (ferWorkerPool[0] || ferWorkerInstance) : null;
  }

  function getFerWorkers() {
    return workerMode ? ferWorkerPool.slice() : [];
  }

  function isWorkerMode() {
    return Boolean(workerMode && workerInstance);
  }

  /**
   * Properly deletes WASM CascadeClassifier and DNN objects to free memory.
   */
  function dispose() {
    if (workerInstance) {
      workerInstance.terminate();
      workerInstance = null;
    }
    while (ferWorkerPool.length > 0) {
      const w = ferWorkerPool.pop();
      try {
        w.terminate();
      } catch {
        // Ignore
      }
    }
    if (ferWorkerInstance) {
      try {
        ferWorkerInstance.terminate();
      } catch {
        // Ignore
      }
      ferWorkerInstance = null;
    }
    workerMode = false;
    if (faceClassifier) {
      faceClassifier.delete();
      faceClassifier = null;
    }
    if (smileClassifier) {
      smileClassifier.delete();
      smileClassifier = null;
    }
    if (yunetDetector) {
      yunetDetector.delete();
      yunetDetector = null;
    }
    if (ferNet) {
      ferNet.delete();
      ferNet = null;
    }
    initialized = false;
    aiInitialized = false;
    initAllPromise = null;
  }

  window.addEventListener('pagehide', dispose);
  window.addEventListener('beforeunload', dispose);

  window.SmileCaptureCascades = {
    initialize,
    loadOpenCV,
    loadFaceCascade,
    loadSmileCascade,
    loadAiModels,
    isOpenCVReady,
    areClassifiersReady,
    areAiModelsReady,
    getCV,
    getClassifiers,
    getWorker,
    getFerWorker,
    getFerWorkers,
    isWorkerMode,
    dispose,
  };
})();
