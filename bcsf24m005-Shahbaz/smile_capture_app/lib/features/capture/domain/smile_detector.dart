import 'camera_frame.dart';
import 'smile_result.dart';

/// Pure-Dart strategy interface for on-device smile detection.
///
/// Decouples UI, state management, and trigger logic from the underlying
/// vision backend (Haar cascades, mock, or future YuNet + MobileFaceNet).
abstract interface class SmileDetector {
  /// Loads models or prepares worker resources before inference begins.
  Future<void> init();

  /// Runs face and smile detection on a single camera frame.
  Future<SmileResult> analyze(CameraFrame frame);

  /// Releases native/isolate resources when the detector is no longer needed.
  Future<void> dispose();
}
