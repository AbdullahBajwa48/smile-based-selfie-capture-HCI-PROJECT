import '../domain/camera_frame.dart';
import '../domain/smile_detector.dart';
import '../domain/smile_result.dart';

/// Deterministic mock detector for UI development and automated testing
/// without requiring a physical camera or OpenCV native binaries.
class MockSmileDetector implements SmileDetector {
  int _tick = 0;
  bool _initialized = false;

  @override
  Future<void> init() async {
    _initialized = true;
    _tick = 0;
  }

  @override
  Future<SmileResult> analyze(CameraFrame frame) async {
    if (!_initialized) return const SmileResult.noFace();
    _tick++;

    // Cycle: 10 frames noFace -> 10 frames faceReady -> 10 frames smiling.
    final step = _tick % 30;
    if (step < 10) {
      return const SmileResult.noFace();
    }

    const box = FaceBox(left: 0.24, top: 0.22, width: 0.52, height: 0.42);
    if (step < 20) {
      return const SmileResult(
        faceFound: true,
        smileFound: false,
        faceBox: box,
      );
    }

    return const SmileResult(
      faceFound: true,
      smileFound: true,
      faceBox: box,
      confidence: 0.92,
    );
  }

  @override
  Future<void> dispose() async {
    _initialized = false;
  }
}
