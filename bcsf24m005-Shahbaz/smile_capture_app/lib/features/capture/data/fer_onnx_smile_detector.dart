import 'dart:async';
import 'dart:isolate';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:opencv_dart/opencv_dart.dart' as cv;

import '../../../core/detection_config.dart';
import '../domain/camera_frame.dart';
import '../domain/smile_detector.dart';
import '../domain/smile_result.dart';
import 'onnx_model_loader.dart';

/// OpenCV Zoo YuNet + MobileFaceNet FER ONNX implementation of [SmileDetector].
///
/// Mirrors Hamza's `smile_detection.py` offline pipeline inside a dedicated
/// background [Isolate]:
/// - Convert camera frame to upright BGR + mirror front camera
/// - Resize to `inferenceWidth` (480px) + low-light mean brightness check
/// - YuNet face + 5 landmarks (`score >= 0.75`, largest face)
/// - 5-point similarity warp to 112x112 template
/// - MobileFaceNet 7-class FER (`happy`, `surprised`, etc.) + EMA + mouth width gate
class FerOnnxSmileDetector implements SmileDetector {
  FerOnnxSmileDetector({
    OnnxModelLoader? modelLoader,
    DetectionConfig? config,
  })  : _modelLoader = modelLoader ?? OnnxModelLoader(),
        _config = config ?? DetectionConfig.fer;

  final OnnxModelLoader _modelLoader;
  final DetectionConfig _config;

  Isolate? _isolate;
  SendPort? _workerPort;
  ReceivePort? _responsePort;
  StreamSubscription<dynamic>? _responseSub;
  Completer<SmileResult>? _pendingResult;
  bool _initialized = false;
  bool _disposed = false;

  @override
  Future<void> init() async {
    if (_initialized || _disposed) return;

    final paths = await _modelLoader.ensureLoaded();
    final readyPort = ReceivePort();
    _responsePort = ReceivePort();

    _isolate = await Isolate.spawn(
      _workerEntry,
      _FerWorkerInit(
        readyPort: readyPort.sendPort,
        responsePort: _responsePort!.sendPort,
        yunetPath: paths.yunetPath,
        ferPath: paths.ferPath,
        config: _config,
      ),
      debugName: 'fer_onnx_smile_detector',
    );

    final worker = await readyPort.first;
    readyPort.close();

    if (worker is! SendPort) {
      throw StateError('Failed to initialize FER ONNX isolate: $worker');
    }

    _workerPort = worker;
    _responseSub = _responsePort!.listen((message) {
      final completer = _pendingResult;
      _pendingResult = null;
      if (completer != null && !completer.isCompleted) {
        if (message is SmileResult) {
          completer.complete(message);
        } else {
          completer.complete(const SmileResult.noFace());
        }
      }
    });

    _initialized = true;
  }

  @override
  Future<SmileResult> analyze(CameraFrame frame) async {
    if (!_initialized || _disposed || _workerPort == null) {
      return const SmileResult.noFace();
    }

    if (_pendingResult != null && !_pendingResult!.isCompleted) {
      return _pendingResult!.future;
    }

    final completer = Completer<SmileResult>();
    _pendingResult = completer;

    final buffers = <Uint8List>[
      frame.yBytes,
      if (frame.uBytes != null) frame.uBytes!,
      if (frame.vBytes != null) frame.vBytes!,
    ];

    _workerPort!.send(
      _FerFrameRequest(
        width: frame.width,
        height: frame.height,
        sensorOrientation: frame.sensorOrientation,
        isFrontCamera: frame.isFrontCamera,
        format: frame.format,
        yRowStride: frame.yRowStride,
        uvRowStride: frame.uvRowStride,
        uvPixelStride: frame.uvPixelStride,
        hasU: frame.uBytes != null,
        hasV: frame.vBytes != null,
        transfer: TransferableTypedData.fromList(buffers),
      ),
    );

    return completer.future;
  }

  @override
  Future<void> dispose() async {
    if (_disposed) return;
    _disposed = true;
    _initialized = false;

    final pending = _pendingResult;
    _pendingResult = null;
    if (pending != null && !pending.isCompleted) {
      pending.complete(const SmileResult.noFace());
    }

    _workerPort?.send(null);
    _workerPort = null;
    await _responseSub?.cancel();
    _responseSub = null;
    _responsePort?.close();
    _responsePort = null;
    _isolate?.kill(priority: Isolate.immediate);
    _isolate = null;
  }
}

class _FerWorkerInit {
  const _FerWorkerInit({
    required this.readyPort,
    required this.responsePort,
    required this.yunetPath,
    required this.ferPath,
    required this.config,
  });

  final SendPort readyPort;
  final SendPort responsePort;
  final String yunetPath;
  final String ferPath;
  final DetectionConfig config;
}

class _FerFrameRequest {
  const _FerFrameRequest({
    required this.width,
    required this.height,
    required this.sensorOrientation,
    required this.isFrontCamera,
    required this.format,
    required this.yRowStride,
    required this.uvRowStride,
    required this.uvPixelStride,
    required this.hasU,
    required this.hasV,
    required this.transfer,
  });

  final int width;
  final int height;
  final int sensorOrientation;
  final bool isFrontCamera;
  final CameraFrameFormat format;
  final int yRowStride;
  final int uvRowStride;
  final int uvPixelStride;
  final bool hasU;
  final bool hasV;
  final TransferableTypedData transfer;
}

void _workerEntry(_FerWorkerInit init) {
  final inbox = ReceivePort();
  cv.FaceDetectorYN? yunet;
  cv.Net? ferNet;
  var currentInputSize = (320, 320);
  var happyEma = 0.0;

  try {
    yunet = cv.FaceDetectorYN.fromFile(
      init.yunetPath,
      '',
      currentInputSize,
      scoreThreshold: init.config.yunetScoreThreshold,
      nmsThreshold: 0.3,
      topK: 5000,
    );
    ferNet = cv.Net.fromFile(init.ferPath)
      ..setPreferableBackend(cv.DNN_BACKEND_OPENCV)
      ..setPreferableTarget(cv.DNN_TARGET_CPU);
    init.readyPort.send(inbox.sendPort);
  } catch (e) {
    init.readyPort.send(e.toString());
    inbox.close();
    return;
  }

  inbox.listen((message) {
    if (message == null) {
      yunet?.dispose();
      ferNet?.dispose();
      inbox.close();
      return;
    }

    if (message is _FerFrameRequest) {
      final outcome = _runFerPipeline(
        request: message,
        yunet: yunet!,
        ferNet: ferNet!,
        config: init.config,
        currentInputSize: currentInputSize,
        happyEma: happyEma,
      );
      currentInputSize = outcome.inputSize;
      happyEma = outcome.happyEma;
      init.responsePort.send(outcome.result);
    }
  });
}

({SmileResult result, (int, int) inputSize, double happyEma}) _runFerPipeline({
  required _FerFrameRequest request,
  required cv.FaceDetectorYN yunet,
  required cv.Net ferNet,
  required DetectionConfig config,
  required (int, int) currentInputSize,
  required double happyEma,
}) {
  cv.Mat? rawBgr;
  cv.Mat? rotated;
  cv.Mat? flipped;
  cv.Mat? resized;
  cv.Mat? facesMat;
  cv.Mat? affineMat;
  cv.Mat? aligned;
  cv.Mat? blob;
  cv.Mat? logitsMat;

  var nextSize = currentInputSize;
  var nextEma = happyEma;

  try {
    rawBgr = _buildBgrMat(request);
    if (rawBgr.isEmpty) {
      return (result: const SmileResult.noFace(), inputSize: nextSize, happyEma: 0.0);
    }

    // 1. Upright orientation & selfie horizontal mirror.
    rotated = switch (request.sensorOrientation) {
      90 => cv.rotate(rawBgr, cv.ROTATE_90_CLOCKWISE),
      180 => cv.rotate(rawBgr, cv.ROTATE_180),
      270 => cv.rotate(rawBgr, cv.ROTATE_90_COUNTERCLOCKWISE),
      _ => rawBgr.clone(),
    };

    if (request.isFrontCamera) {
      flipped = cv.flip(rotated, 1);
    } else {
      flipped = rotated;
      rotated = null;
    }

    final srcW = flipped.cols;
    final srcH = flipped.rows;
    if (srcW <= 0 || srcH <= 0) {
      return (result: const SmileResult.noFace(), inputSize: nextSize, happyEma: 0.0);
    }

    // 2. Resize to inferenceWidth (480px) while keeping aspect ratio.
    final targetW = config.inferenceWidth;
    final targetH = ((srcH * targetW) / srcW).round().clamp(1, 4096);
    resized = cv.resize(flipped, (targetW, targetH));

    // Low-light check from mean BGR luminance.
    final meanScalar = cv.mean(resized);
    final avgLuma = (meanScalar.val1 + meanScalar.val2 + meanScalar.val3) / 3.0;
    meanScalar.dispose();
    final isLowLight = avgLuma < config.lowLightThreshold;

    // 3. YuNet face + 5 landmarks.
    final size = (targetW, targetH);
    if (size != nextSize) {
      yunet.setInputSize(size);
      nextSize = size;
    }

    facesMat = yunet.detect(resized);
    if (facesMat.isEmpty || facesMat.rows == 0) {
      return (
        result: SmileResult.noFace(isLowLight: isLowLight),
        inputSize: nextSize,
        happyEma: 0.0,
      );
    }

    // Pick largest face area (w * h).
    var bestRow = 0;
    var bestArea = -1.0;
    for (var r = 0; r < facesMat.rows; r++) {
      final w = facesMat.at<double>(r, 2);
      final h = facesMat.at<double>(r, 3);
      final area = w * h;
      if (area > bestArea) {
        bestArea = area;
        bestRow = r;
      }
    }

    final fx = facesMat.at<double>(bestRow, 0);
    final fy = facesMat.at<double>(bestRow, 1);
    final fw = facesMat.at<double>(bestRow, 2);
    final fh = facesMat.at<double>(bestRow, 3);

    final faceBox = FaceBox(
      left: (fx / targetW).clamp(0.0, 1.0),
      top: (fy / targetH).clamp(0.0, 1.0),
      width: (fw / targetW).clamp(0.0, 1.0),
      height: (fh / targetH).clamp(0.0, 1.0),
    );

    final landmarks = <math.Point<double>>[
      math.Point(facesMat.at<double>(bestRow, 4), facesMat.at<double>(bestRow, 5)),
      math.Point(facesMat.at<double>(bestRow, 6), facesMat.at<double>(bestRow, 7)),
      math.Point(facesMat.at<double>(bestRow, 8), facesMat.at<double>(bestRow, 9)),
      math.Point(facesMat.at<double>(bestRow, 10), facesMat.at<double>(bestRow, 11)),
      math.Point(facesMat.at<double>(bestRow, 12), facesMat.at<double>(bestRow, 13)),
    ];

    final mouthDx = landmarks[3].x - landmarks[4].x;
    final mouthDy = landmarks[3].y - landmarks[4].y;
    final mouthWidthRatio =
        math.sqrt(mouthDx * mouthDx + mouthDy * mouthDy) / math.max(fw, 1.0);

    // 4. Similarity warp to 112x112 FER template.
    final matrixValues = estimateSimilarityTransform2D(landmarks, _ferStdPoints);
    if (matrixValues == null) {
      return (
        result: SmileResult(
          faceFound: true,
          smileFound: false,
          isLowLight: isLowLight,
          faceBox: faceBox,
          statusHint: 'Face the camera',
        ),
        inputSize: nextSize,
        happyEma: nextEma,
      );
    }

    affineMat = cv.Mat.fromList(2, 3, cv.MatType.CV_64FC1, matrixValues);
    aligned = cv.warpAffine(resized, affineMat, (112, 112));

    // 5. MobileFaceNet FER: BGR -> RGB, (x/255 - 0.5)/0.5 == (x - 127.5)/127.5.
    final mean = cv.Scalar(127.5, 127.5, 127.5, 0.0);
    blob = cv.blobFromImage(
      aligned,
      scalefactor: 1.0 / 127.5,
      size: (112, 112),
      mean: mean,
      swapRB: true,
    );
    mean.dispose();

    ferNet.setInput(blob, name: 'data');
    logitsMat = ferNet.forward(outputName: 'label');

    final logits = List<double>.generate(
      ferExpressions.length,
      (i) => logitsMat!.at<double>(0, i),
    );
    final probs = softmaxProbs(logits);
    final happyProb = probs[ferHappyIndex];
    nextEma = nextEma == 0.0
        ? happyProb
        : config.emaAlpha * happyProb + (1.0 - config.emaAlpha) * nextEma;

    final gate = evaluateFerSmile(
      probs: probs,
      happyEma: nextEma,
      mouthWidthRatio: mouthWidthRatio,
      config: config,
    );

    return (
      result: SmileResult(
        faceFound: true,
        smileFound: gate.isGenuine,
        isLowLight: isLowLight,
        faceBox: faceBox,
        confidence: nextEma,
        statusHint: gate.statusHint,
      ),
      inputSize: nextSize,
      happyEma: nextEma,
    );
  } catch (_) {
    return (result: const SmileResult.noFace(), inputSize: nextSize, happyEma: 0.0);
  } finally {
    logitsMat?.dispose();
    blob?.dispose();
    aligned?.dispose();
    affineMat?.dispose();
    facesMat?.dispose();
    resized?.dispose();
    flipped?.dispose();
    rotated?.dispose();
    rawBgr?.dispose();
  }
}

/// Official OpenCV Zoo FER 112x112 alignment target landmarks.
const _ferStdPoints = <math.Point<double>>[
  math.Point(38.2946, 51.6963),
  math.Point(73.5318, 51.5014),
  math.Point(56.0252, 71.7366),
  math.Point(41.5493, 92.3655),
  math.Point(70.7299, 92.2041),
];

const ferExpressions = <String>[
  'angry',
  'disgust',
  'fearful',
  'happy',
  'neutral',
  'sad',
  'surprised',
];
const ferHappyIndex = 3;
const ferSurprisedIndex = 6;

/// Closed-form least-squares 2D similarity transform (`[a, -b, tx, b, a, ty]`)
/// mapping [src] 5-point landmarks onto [dst] template points.
List<double>? estimateSimilarityTransform2D(
  List<math.Point<double>> src,
  List<math.Point<double>> dst,
) {
  if (src.length != dst.length || src.isEmpty) return null;
  final n = src.length;

  var sx = 0.0, sy = 0.0, dx = 0.0, dy = 0.0;
  for (var i = 0; i < n; i++) {
    sx += src[i].x;
    sy += src[i].y;
    dx += dst[i].x;
    dy += dst[i].y;
  }
  sx /= n;
  sy /= n;
  dx /= n;
  dy /= n;

  var denom = 0.0;
  var aNum = 0.0;
  var bNum = 0.0;
  for (var i = 0; i < n; i++) {
    final ux = src[i].x - sx;
    final uy = src[i].y - sy;
    final vx = dst[i].x - dx;
    final vy = dst[i].y - dy;
    denom += ux * ux + uy * uy;
    aNum += ux * vx + uy * vy;
    bNum += ux * vy - uy * vx;
  }

  if (denom < 1e-6) return null;
  final a = aNum / denom;
  final b = bNum / denom;
  final tx = dx - a * sx + b * sy;
  final ty = dy - b * sx - a * sy;
  return [a, -b, tx, b, a, ty];
}

/// Numerically stable softmax over raw MobileFaceNet logits.
List<double> softmaxProbs(List<double> logits) {
  if (logits.isEmpty) return const [];
  var maxVal = logits[0];
  for (var i = 1; i < logits.length; i++) {
    if (logits[i] > maxVal) maxVal = logits[i];
  }
  final exps = List<double>.filled(logits.length, 0.0);
  var sum = 0.0;
  for (var i = 0; i < logits.length; i++) {
    final e = math.exp(logits[i] - maxVal);
    exps[i] = e;
    sum += e;
  }
  if (sum <= 0.0) return exps;
  for (var i = 0; i < exps.length; i++) {
    exps[i] /= sum;
  }
  return exps;
}

/// Evaluates Hamza's finalized FER expression + mouth-width gates.
({bool isGenuine, String statusHint}) evaluateFerSmile({
  required List<double> probs,
  required double happyEma,
  required double mouthWidthRatio,
  required DetectionConfig config,
}) {
  final happy = probs[ferHappyIndex];
  final surprised = probs[ferSurprisedIndex];

  var topIndex = 0;
  for (var i = 1; i < probs.length; i++) {
    if (probs[i] > probs[topIndex]) topIndex = i;
  }
  final topName = ferExpressions[topIndex];

  if (mouthWidthRatio < config.minMouthWidthRatio) {
    return (isGenuine: false, statusHint: 'Smile wider');
  }
  if (surprised >= config.maxSurprisedProb || topName == 'surprised') {
    return (isGenuine: false, statusHint: 'Mouth open - not a smile');
  }
  if (topName == 'neutral') {
    return (isGenuine: false, statusHint: 'Face locked - smile');
  }
  if (topIndex != ferHappyIndex) {
    return (isGenuine: false, statusHint: 'Not a smile');
  }
  if (happy < config.minHappyProb || happyEma < config.minHappyEma) {
    return (isGenuine: false, statusHint: 'Smile a bit more');
  }
  return (isGenuine: true, statusHint: 'Smile confirmed - hold');
}

cv.Mat _buildBgrMat(_FerFrameRequest request) {
  final materialized = request.transfer.materialize().asUint8List();
  final w = request.width;
  final h = request.height;

  if (request.format == CameraFrameFormat.bgra8888) {
    final tightlyPacked = _stripRowPadding(
      materialized,
      rows: h,
      rowBytes: w * 4,
      stride: request.yRowStride,
    );
    final vec = cv.VecU8.fromList(tightlyPacked);
    final bgra = cv.Mat.fromVec(
      vec,
      rows: h,
      cols: w,
      type: cv.MatType.CV_8UC4,
      copyData: true,
    );
    vec.dispose();
    try {
      return cv.cvtColor(bgra, cv.COLOR_BGRA2BGR);
    } finally {
      bgra.dispose();
    }
  }

  // Extract Y, U, V plane slices from the transferred contiguous buffer.
  final yLen = h * request.yRowStride;
  final yEnd = yLen.clamp(0, materialized.length);
  final uvHeight = (h + 1) >> 1;

  if (!request.hasU || !request.hasV) {
    final gray = _stripRowPadding(
      Uint8List.sublistView(materialized, 0, yEnd),
      rows: h,
      rowBytes: w,
      stride: request.yRowStride,
    );
    final vec = cv.VecU8.fromList(gray);
    final grayMat = cv.Mat.fromVec(
      vec,
      rows: h,
      cols: w,
      type: cv.MatType.CV_8UC1,
      copyData: true,
    );
    vec.dispose();
    try {
      return cv.cvtColor(grayMat, cv.COLOR_GRAY2BGR);
    } finally {
      grayMat.dispose();
    }
  }

  final uvPlaneLen = uvHeight * request.uvRowStride;
  final uStart = yEnd;
  final uEnd = (uStart + uvPlaneLen).clamp(uStart, materialized.length);
  final vStart = uEnd;
  final vEnd = (vStart + uvPlaneLen).clamp(vStart, materialized.length);

  final bgrBytes = Uint8List(w * h * 3);
  final yRowStride = request.yRowStride;
  final uvRowStride = request.uvRowStride;
  final uvPixelStride = request.uvPixelStride;

  var dstIdx = 0;
  for (var y = 0; y < h; y++) {
    final yRowOffset = y * yRowStride;
    final uvRowOffset = (y >> 1) * uvRowStride;
    for (var x = 0; x < w; x++) {
      final yIndex = yRowOffset + x;
      final uvColOffset = (x >> 1) * uvPixelStride;
      final uIndex = uStart + uvRowOffset + uvColOffset;
      final vIndex = vStart + uvRowOffset + uvColOffset;

      final yp = yIndex < yEnd ? materialized[yIndex] : 0;
      final up = uIndex < uEnd ? materialized[uIndex] - 128 : 0;
      final vp = vIndex < vEnd ? materialized[vIndex] - 128 : 0;

      // BT.601 integer YUV -> BGR conversion.
      final r = (yp + ((1436 * vp) >> 10)).clamp(0, 255);
      final g = (yp - ((352 * up + 731 * vp) >> 10)).clamp(0, 255);
      final b = (yp + ((1815 * up) >> 10)).clamp(0, 255);

      bgrBytes[dstIdx++] = b;
      bgrBytes[dstIdx++] = g;
      bgrBytes[dstIdx++] = r;
    }
  }

  final vec = cv.VecU8.fromList(bgrBytes);
  try {
    return cv.Mat.fromVec(
      vec,
      rows: h,
      cols: w,
      type: cv.MatType.CV_8UC3,
      copyData: true,
    );
  } finally {
    vec.dispose();
  }
}

Uint8List _stripRowPadding(
  Uint8List source, {
  required int rows,
  required int rowBytes,
  required int stride,
}) {
  final expectedLength = rows * rowBytes;
  if (stride <= rowBytes && source.length >= expectedLength) {
    return source.length == expectedLength
        ? source
        : Uint8List.sublistView(source, 0, expectedLength);
  }

  final out = Uint8List(expectedLength);
  for (var r = 0; r < rows; r++) {
    final srcOffset = r * stride;
    if (srcOffset + rowBytes > source.length) break;
    out.setRange(r * rowBytes, (r + 1) * rowBytes, source, srcOffset);
  }
  return out;
}
