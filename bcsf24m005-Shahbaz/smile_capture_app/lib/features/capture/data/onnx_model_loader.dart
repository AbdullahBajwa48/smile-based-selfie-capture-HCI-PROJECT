import 'dart:io';

import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

/// Local filesystem paths to Hamza's YuNet and MobileFaceNet ONNX models.
class OnnxModelPaths {
  const OnnxModelPaths({
    required this.yunetPath,
    required this.ferPath,
  });

  final String yunetPath;
  final String ferPath;
}

/// Copies bundled ONNX models from Flutter assets into writable app storage
/// so OpenCV (`FaceDetectorYN` and `cv.Net.fromFile`) can load them offline.
class OnnxModelLoader {
  static const _yunetAsset = 'assets/models/face_detection_yunet_2023mar.onnx';
  static const _ferAsset =
      'assets/models/facial_expression_recognition_mobilefacenet_2022july.onnx';

  Future<OnnxModelPaths> ensureLoaded() async {
    final supportDir = await getApplicationSupportDirectory();
    final modelsDir = Directory('${supportDir.path}/models');
    if (!await modelsDir.exists()) {
      await modelsDir.create(recursive: true);
    }

    final yunetPath = await _copyAssetIfNeeded(
      _yunetAsset,
      '${modelsDir.path}/face_detection_yunet_2023mar.onnx',
    );
    final ferPath = await _copyAssetIfNeeded(
      _ferAsset,
      '${modelsDir.path}/facial_expression_recognition_mobilefacenet_2022july.onnx',
    );

    return OnnxModelPaths(yunetPath: yunetPath, ferPath: ferPath);
  }

  Future<String> _copyAssetIfNeeded(String assetKey, String targetPath) async {
    final file = File(targetPath);
    if (await file.exists() && await file.length() > 0) {
      return targetPath;
    }

    final data = await rootBundle.load(assetKey);
    final bytes = data.buffer.asUint8List(
      data.offsetInBytes,
      data.lengthInBytes,
    );
    await file.writeAsBytes(bytes, flush: true);
    return targetPath;
  }
}
