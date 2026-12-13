import 'dart:async';
import 'dart:isolate';
import 'dart:typed_data';

import 'package:opencv_dart/opencv_dart.dart' as cv;

import '../../../core/detection_config.dart';
import '../domain/camera_frame.dart';
import '../domain/smile_detector.dart';
import '../domain/smile_result.dart';
import 'cascade_loader.dart';

/// OpenCV Haar cascade implementation of [SmileDetector].
///
/// Loads `haarcascade_frontalface_default.xml` and `haarcascade_smile.xml`
/// inside a dedicated background [Isolate] and runs the Spec Sheet pipeline:
/// rotate upright -> resize 480px -> grayscale -> low-light check ->
/// `equalizeHist` -> largest face -> lower-50% mouth ROI -> smile cascade.
class HaarSmileDetector implements SmileDetector {
  HaarSmileDetector({
    CascadeLoader? cascadeLoader,
    DetectionConfig? config,
  })  : _cascadeLoader = cascadeLoader ?? CascadeLoader(),
        _config = config ?? DetectionConfig.current;

  final CascadeLoader _cascadeLoader;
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

    final paths = await _cascadeLoader.ensureLoaded();
    final readyPort = ReceivePort();
    _responsePort = ReceivePort();

    _isolate = await Isolate.spawn(
      _workerEntry,
      _WorkerInit(
        readyPort: readyPort.sendPort,
        responsePort: _responsePort!.sendPort,
        faceCascadePath: paths.faceCascadePath,
        smileCascadePath: paths.smileCascadePath,
        config: _config,
      ),
      debugName: 'haar_smile_detector',
    );

    final worker = await readyPort.first;
    readyPort.close();

    if (worker is! SendPort) {
      throw StateError('Failed to initialize Haar detector isolate: $worker');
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

    // Drop incoming frames if an inference pass is already in flight.
    if (_pendingResult != null && !_pendingResult!.isCompleted) {
      return _pendingResult!.future;
    }

    final completer = Completer<SmileResult>();
    _pendingResult = completer;

    _workerPort!.send(
      _FrameRequest(
        width: frame.width,
        height: frame.height,
        sensorOrientation: frame.sensorOrientation,
        isFrontCamera: frame.isFrontCamera,
        format: frame.format,
        yRowStride: frame.yRowStride,
        yTransfer: TransferableTypedData.fromList([frame.yBytes]),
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

class _WorkerInit {
  const _WorkerInit({
    required this.readyPort,
    required this.responsePort,
    required this.faceCascadePath,
    required this.smileCascadePath,
    required this.config,
  });

  final SendPort readyPort;
  final SendPort responsePort;
  final String faceCascadePath;
  final String smileCascadePath;
  final DetectionConfig config;
}

class _FrameRequest {
  const _FrameRequest({
    required this.width,
    required this.height,
    required this.sensorOrientation,
    required this.isFrontCamera,
    required this.format,
    required this.yRowStride,
    required this.yTransfer,
  });

  final int width;
  final int height;
  final int sensorOrientation;
  final bool isFrontCamera;
  final CameraFrameFormat format;
  final int yRowStride;
  final TransferableTypedData yTransfer;
}

void _workerEntry(_WorkerInit init) {
  final inbox = ReceivePort();
  cv.CascadeClassifier? faceCascade;
  cv.CascadeClassifier? smileCascade;

  try {
    faceCascade = cv.CascadeClassifier.fromFile(init.faceCascadePath);
    smileCascade = cv.CascadeClassifier.fromFile(init.smileCascadePath);
    init.readyPort.send(inbox.sendPort);
  } catch (e) {
    init.readyPort.send(e.toString());
    inbox.close();
    return;
  }

  inbox.listen((message) {
    if (message == null) {
      faceCascade?.dispose();
      smileCascade?.dispose();
      inbox.close();
      return;
    }

    if (message is _FrameRequest) {
      final result = _runPipeline(
        request: message,
        faceCascade: faceCascade!,
        smileCascade: smileCascade!,
        config: init.config,
      );
      init.responsePort.send(result);
    }
  });
}

SmileResult _runPipeline({
  required _FrameRequest request,
  required cv.CascadeClassifier faceCascade,
  required cv.CascadeClassifier smileCascade,
  required DetectionConfig config,
}) {
  cv.Mat? rawGray;
  cv.Mat? rotated;
  cv.Mat? flipped;
  cv.Mat? resized;
  cv.Mat? equalized;
  cv.Mat? mouthRoi;
  cv.VecRect? faces;
  cv.VecRect? smiles;

  try {
    rawGray = _buildGrayMat(request);
    if (rawGray.isEmpty) {
      return const SmileResult.noFace();
    }

    // 1. Rotate frame upright using camera sensor orientation.
    rotated = switch (request.sensorOrientation) {
      90 => cv.rotate(rawGray, cv.ROTATE_90_CLOCKWISE),
      180 => cv.rotate(rawGray, cv.ROTATE_180),
      270 => cv.rotate(rawGray, cv.ROTATE_90_COUNTERCLOCKWISE),
      _ => rawGray.clone(),
    };

    // Mirror horizontally for front camera so normalized FaceBox matches preview.
    if (request.isFrontCamera) {
      flipped = cv.flip(rotated, 1);
    } else {
      flipped = rotated;
      rotated = null;
    }

    // 2. Resize to target inference width while preserving aspect ratio.
    final srcW = flipped.cols;
    final srcH = flipped.rows;
    if (srcW <= 0 || srcH <= 0) {
      return const SmileResult.noFace();
    }

    final targetW = config.inferenceWidth;
    final targetH = ((srcH * targetW) / srcW).round().clamp(1, 4096);
    resized = cv.resize(flipped, (targetW, targetH));

    // 3. Mean brightness check for low-light warning.
    final meanScalar = cv.mean(resized);
    final brightness = meanScalar.val1;
    meanScalar.dispose();
    final isLowLight = brightness < config.lowLightThreshold;

    // 4. Contrast normalization via histogram equalization.
    if (config.useHistEqualization) {
      equalized = cv.equalizeHist(resized);
    } else {
      equalized = resized;
      resized = null;
    }

    // 5. Face detection (pick largest face area w * h).
    faces = faceCascade.detectMultiScale(
      equalized,
      scaleFactor: config.faceScaleFactor,
      minNeighbors: config.faceMinNeighbors,
      minSize: (config.faceMinSize, config.faceMinSize),
    );

    if (faces.isEmpty) {
      return SmileResult.noFace(isLowLight: isLowLight);
    }

    cv.Rect bestFace = faces.first;
    int bestArea = bestFace.width * bestFace.height;
    for (var i = 1; i < faces.length; i++) {
      final candidate = faces[i];
      final area = candidate.width * candidate.height;
      if (area > bestArea) {
        bestFace = candidate;
        bestArea = area;
      }
    }

    final faceBox = FaceBox(
      left: (bestFace.x / targetW).clamp(0.0, 1.0),
      top: (bestFace.y / targetH).clamp(0.0, 1.0),
      width: (bestFace.width / targetW).clamp(0.0, 1.0),
      height: (bestFace.height / targetH).clamp(0.0, 1.0),
    );

    // 6. Crop lower-face mouth ROI.
    final roiX = (bestFace.x + bestFace.width * config.mouthRoiX)
        .round()
        .clamp(0, targetW - 1);
    final roiY = (bestFace.y + bestFace.height * config.mouthRoiY)
        .round()
        .clamp(0, targetH - 1);
    final roiW = (bestFace.width * config.mouthRoiW)
        .round()
        .clamp(1, targetW - roiX);
    final roiH = (bestFace.height * config.mouthRoiH)
        .round()
        .clamp(1, targetH - roiY);

    if (roiW < config.smileMinWidth || roiH < config.smileMinHeight) {
      return SmileResult(
        faceFound: true,
        smileFound: false,
        isLowLight: isLowLight,
        faceBox: faceBox,
      );
    }

    mouthRoi = cv.Mat.fromMat(
      equalized,
      roi: cv.Rect(roiX, roiY, roiW, roiH),
    );

    // 7. Smile detection strictly inside mouth ROI.
    smiles = smileCascade.detectMultiScale(
      mouthRoi,
      scaleFactor: config.smileScaleFactor,
      minNeighbors: config.smileMinNeighbors,
      minSize: (config.smileMinWidth, config.smileMinHeight),
    );

    return SmileResult(
      faceFound: true,
      smileFound: smiles.isNotEmpty,
      isLowLight: isLowLight,
      faceBox: faceBox,
    );
  } catch (_) {
    return const SmileResult.noFace();
  } finally {
    smiles?.dispose();
    faces?.dispose();
    mouthRoi?.dispose();
    equalized?.dispose();
    resized?.dispose();
    flipped?.dispose();
    rotated?.dispose();
    rawGray?.dispose();
  }
}

cv.Mat _buildGrayMat(_FrameRequest request) {
  final rawBytes = request.yTransfer.materialize().asUint8List();
  final w = request.width;
  final h = request.height;

  if (request.format == CameraFrameFormat.bgra8888) {
    final tightlyPacked = _stripRowPadding(
      rawBytes,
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
      return cv.cvtColor(bgra, cv.COLOR_BGRA2GRAY);
    } finally {
      bgra.dispose();
    }
  }

  // YUV420 / NV21: plane 0 is already 8-bit grayscale luma (Y).
  final grayBytes = _stripRowPadding(
    rawBytes,
    rows: h,
    rowBytes: w,
    stride: request.yRowStride,
  );
  final vec = cv.VecU8.fromList(grayBytes);
  try {
    return cv.Mat.fromVec(
      vec,
      rows: h,
      cols: w,
      type: cv.MatType.CV_8UC1,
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
