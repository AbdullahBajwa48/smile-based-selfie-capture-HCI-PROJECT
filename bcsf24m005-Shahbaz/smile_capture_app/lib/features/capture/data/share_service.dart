import 'package:flutter/services.dart';

/// Invokes the native Android share sheet for a captured JPEG file.
class ShareService {
  static const _channel = MethodChannel(
    'com.pucit.bcsf24m005.smile_capture_app/share',
  );

  Future<void> shareImage(String imagePath) async {
    await _channel.invokeMethod<bool>('shareImage', {'path': imagePath});
  }
}
