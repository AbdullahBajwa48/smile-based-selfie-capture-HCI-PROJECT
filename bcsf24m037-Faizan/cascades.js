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

  let openCVPromise = null;
  let initAllPromise = null;
  let initialized = false;
  let aiInitialized = false;

  /**
   * Returns true once OpenCV.js runtime and core constructors are available.
   */
  function isOpenCVReady() {
    return Boolean(
      cvInstance &&
        typeof cvInstance.Mat === 'function' &&
        typeof cvInstance.CascadeClassifier === 'function' &&
        typeof cvInstance.FS_createDataFile === 'function'
    );
  }

  /**
   * Returns true only when both face and smile classifiers are loaded and non-empty.
   */
  function areClassifiersReady() {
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
   * Returns true when both YuNet face detector and MobileFaceNet expression net are loaded.
   */
  function areAiModelsReady() {
    return Boolean(
      aiInitialized &&
        isOpenCVReady() &&
        yunetDetector &&
        ferNet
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
    const scoreThresh = typeof spec.yunetScoreThreshold === 'number' ? spec.yunetScoreThreshold : 0.75;
    const nmsThresh = typeof spec.yunetNmsThreshold === 'number' ? spec.yunetNmsThreshold : 0.30;
    const topK = typeof spec.yunetTopK === 'number' ? spec.yunetTopK : 5000;

    await Promise.all([
      loadBinaryIntoVirtualFS(cvInstance, AI_MODEL_PATHS.yunet.virtualFile, AI_MODEL_PATHS.yunet.url),
      loadBinaryIntoVirtualFS(cvInstance, AI_MODEL_PATHS.fer.virtualFile, AI_MODEL_PATHS.fer.url),
    ]);

    if (yunetDetector) {
      yunetDetector.delete();
      yunetDetector = null;
    }
    if (ferNet) {
      ferNet.delete();
      ferNet = null;
    }

    yunetDetector = new cvInstance.FaceDetectorYN(
      `/${AI_MODEL_PATHS.yunet.virtualFile}`,
      '',
      new cvInstance.Size(320, 320),
      scoreThresh,
      nmsThresh,
      topK
    );

    ferNet = cvInstance.readNetFromONNX(`/${AI_MODEL_PATHS.fer.virtualFile}`);
    if (typeof ferNet.setPreferableBackend === 'function' && typeof cvInstance.DNN_BACKEND_OPENCV === 'number') {
      ferNet.setPreferableBackend(cvInstance.DNN_BACKEND_OPENCV);
    }
    if (typeof ferNet.setPreferableTarget === 'function' && typeof cvInstance.DNN_TARGET_CPU === 'number') {
      ferNet.setPreferableTarget(cvInstance.DNN_TARGET_CPU);
    }

    aiInitialized = true;
    return { yunetDetector, ferNet };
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

  /**
   * Properly deletes WASM CascadeClassifier and DNN objects to free memory.
   */
  function dispose() {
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
    dispose,
  };
})();
