import 'package:flutter_test/flutter_test.dart';
import 'package:smile_capture_app/core/detection_config.dart';

void main() {
  group('DetectionConfig', () {
    test('current points to fer with Hamza YuNet + MobileFaceNet constants', () {
      const config = DetectionConfig.current;

      expect(config, same(DetectionConfig.fer));
      expect(config.inferenceWidth, 480);
      expect(config.lowLightThreshold, 45);
      expect(config.yunetScoreThreshold, 0.75);
      expect(config.minHappyProb, 0.58);
      expect(config.minHappyEma, 0.50);
      expect(config.emaAlpha, 0.40);
      expect(config.maxSurprisedProb, 0.20);
      expect(config.minMouthWidthRatio, 0.26);
      expect(config.requiredSmileFrames, 10);
      expect(config.cooldownSeconds, 3.0);
    });

    test('vFinal preserves Hamza Haar parameters', () {
      const config = DetectionConfig.vFinal;

      expect(config.inferenceWidth, 480);
      expect(config.useHistEqualization, isTrue);
      expect(config.faceScaleFactor, 1.1);
      expect(config.faceMinNeighbors, 5);
      expect(config.faceMinSize, 80);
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
