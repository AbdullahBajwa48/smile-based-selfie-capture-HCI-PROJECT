import 'dart:io';

import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

/// Paths to the copied Haar cascade XML files on local device storage.
class CascadePaths {
  const CascadePaths({
    required this.faceCascadePath,
    required this.smileCascadePath,
  });

  final String faceCascadePath;
  final String smileCascadePath;
}

/// Copies bundled OpenCV Haar XML models from Flutter assets into writable
/// local app storage so `cv.CascadeClassifier.fromFile` can load them offline.
class CascadeLoader {
  static const _faceAsset = 'assets/models/haarcascade_frontalface_default.xml';
  static const _smileAsset = 'assets/models/haarcascade_smile.xml';

  Future<CascadePaths> ensureLoaded() async {
    final supportDir = await getApplicationSupportDirectory();
    final modelsDir = Directory('${supportDir.path}/models');
    if (!await modelsDir.exists()) {
      await modelsDir.create(recursive: true);
    }

    final facePath = await _copyAssetIfNeeded(
      _faceAsset,
      '${modelsDir.path}/haarcascade_frontalface_default.xml',
    );
    final smilePath = await _copyAssetIfNeeded(
      _smileAsset,
      '${modelsDir.path}/haarcascade_smile.xml',
    );

    return CascadePaths(
      faceCascadePath: facePath,
      smileCascadePath: smilePath,
    );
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
