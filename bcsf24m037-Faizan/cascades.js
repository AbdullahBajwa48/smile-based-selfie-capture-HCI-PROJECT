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

  const OPENCV_SCRIPT_URL = 'assets/opencv/opencv.js';
  const CASCADE_PATHS = {
    face: {
      virtualFile: 'haarcascade_frontalface_default.xml',
      url: 'assets/cascades/haarcascade_frontalface_default.xml',
    },
    smile: {
      virtualFile: 'haarcascade_smile.xml',
      url: 'assets/cascades/haarcascade_smile.xml',
    },
  };

  let cvInstance = null;
  let faceClassifier = null;
  let smileClassifier = null;

  let openCVPromise = null;
  let initAllPromise = null;
  let initialized = false;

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
        reject(new Error('Unable to load OpenCV.js from assets/opencv/opencv.js.'));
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
        initialized = true;

        notify({
          step: 'ready',
          message: 'Smile classifier ready.',
          opencvReady: true,
          faceReady: true,
          smileReady: true,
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
    };
  }

  /**
   * Properly deletes WASM CascadeClassifier objects to free memory.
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
    initialized = false;
    initAllPromise = null;
  }

  window.addEventListener('pagehide', dispose);
  window.addEventListener('beforeunload', dispose);

  window.SmileCaptureCascades = {
    initialize,
    loadOpenCV,
    loadFaceCascade,
    loadSmileCascade,
    isOpenCVReady,
    areClassifiersReady,
    getCV,
    getClassifiers,
    dispose,
  };
})();
