import 'dart:typed_data';

/// Pixel layout of a live camera frame passed into a [SmileDetector].
enum CameraFrameFormat { yuv420, bgra8888, nv21 }

/// Pure-Dart immutable snapshot of a camera stream frame.
///
/// Carrying optional color planes alongside the Y (luma) plane allows
/// grayscale detectors (Haar) to skip YUV-to-RGB conversion while still
/// supporting future RGB/CNN detectors (e.g., YuNet + MobileFaceNet)
/// without altering the [SmileDetector] interface.
class CameraFrame {
  const CameraFrame({
    required this.width,
    required this.height,
    required this.sensorOrientation,
    required this.isFrontCamera,
    required this.format,
    required this.yBytes,
    required this.yRowStride,
    this.uBytes,
    this.vBytes,
    this.uvRowStride = 0,
    this.uvPixelStride = 1,
  });

  final int width;
  final int height;

  /// Sensor clockwise rotation in degrees (typically 270 on front Android).
  final int sensorOrientation;
  final bool isFrontCamera;
  final CameraFrameFormat format;

  /// Primary plane bytes (Y luma for YUV420/NV21, or packed BGRA for BGRA8888).
  final Uint8List yBytes;
  final int yRowStride;

  /// Optional chroma planes for color-based detectors.
  final Uint8List? uBytes;
  final Uint8List? vBytes;
  final int uvRowStride;
  final int uvPixelStride;
}
