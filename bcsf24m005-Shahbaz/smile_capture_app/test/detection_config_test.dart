import 'package:flutter_test/flutter_test.dart';
import 'package:smile_capture_app/core/detection_config.dart';

void main() {
  group('DetectionConfig', () {
    test('current points to vFinal with Hamza finalized Haar parameters', () {
      const config = DetectionConfig.current;

      expect(config, same(DetectionConfig.vFinal));
      expect(config.inferenceWidth, 480);
      expect(config.useHistEqualization, isTrue);
      expect(config.lowLightThreshold, 45);
      expect(config.faceScaleFactor, 1.1);
      expect(config.faceMinNeighbors, 5);
      expect(config.faceMinSize, 80);
      expect(config.mouthRoiX, 0.0);
      expect(config.mouthRoiY, 0.5);
      expect(config.mouthRoiW, 1.0);
      expect(config.mouthRoiH, 0.5);
      expect(config.smileScaleFactor, 1.8);
      expect(config.smileMinNeighbors, 28);
      expect(config.smileMinWidth, 32);
      expect(config.smileMinHeight, 16);
      expect(config.requiredSmileFrames, 6);
      expect(config.cooldownSeconds, 3.0);
    });

    test('v1 preserves initial baseline defaults', () {
      const v1 = DetectionConfig.v1;
      expect(v1.faceScaleFactor, 1.15);
      expect(v1.faceMinSize, 100);
      expect(v1.smileScaleFactor, 1.70);
      expect(v1.smileMinNeighbors, 22);
      expect(v1.smileMinWidth, 25);
      expect(v1.smileMinHeight, 25);
    });
  });
}
