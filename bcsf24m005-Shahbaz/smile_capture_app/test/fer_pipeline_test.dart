import 'dart:math' as math;

import 'package:flutter_test/flutter_test.dart';
import 'package:smile_capture_app/core/detection_config.dart';
import 'package:smile_capture_app/features/capture/data/fer_onnx_smile_detector.dart';

void main() {
  group('FER pipeline helpers', () {
    test('softmaxProbs produces valid normalized probabilities', () {
      final probs = softmaxProbs([0.0, 0.0, 0.0, 4.0, 1.0, 0.0, 0.0]);
      expect(probs.length, ferExpressions.length);
      final total = probs.reduce((a, b) => a + b);
      expect(total, closeTo(1.0, 1e-9));
      expect(probs[ferHappyIndex], greaterThan(0.8));
    });

    test('estimateSimilarityTransform2D recovers scale and translation', () {
      const src = [
        math.Point(10.0, 20.0),
        math.Point(30.0, 20.0),
        math.Point(20.0, 30.0),
        math.Point(12.0, 40.0),
        math.Point(28.0, 40.0),
      ];
      final dst = src
          .map((p) => math.Point(p.x * 2.0 + 5.0, p.y * 2.0 - 3.0))
          .toList();

      final m = estimateSimilarityTransform2D(src, dst);
      expect(m, isNotNull);
      expect(m![0], closeTo(2.0, 1e-6));
      expect(m[1], closeTo(0.0, 1e-6));
      expect(m[2], closeTo(5.0, 1e-6));
      expect(m[3], closeTo(0.0, 1e-6));
      expect(m[4], closeTo(2.0, 1e-6));
      expect(m[5], closeTo(-3.0, 1e-6));
    });

    test('evaluateFerSmile rejects angry, surprised, and narrow mouth', () {
      const cfg = DetectionConfig.fer;

      // Angry top class -> rejected
      final angry = evaluateFerSmile(
        probs: [0.80, 0.02, 0.02, 0.05, 0.08, 0.02, 0.01],
        happyEma: 0.05,
        mouthWidthRatio: 0.30,
        config: cfg,
      );
      expect(angry.isGenuine, isFalse);
      expect(angry.statusHint, 'Not a smile');

      // Surprised / open mouth -> rejected
      final surprised = evaluateFerSmile(
        probs: [0.01, 0.01, 0.01, 0.65, 0.02, 0.00, 0.30],
        happyEma: 0.65,
        mouthWidthRatio: 0.32,
        config: cfg,
      );
      expect(surprised.isGenuine, isFalse);
      expect(surprised.statusHint, 'Mouth open - not a smile');

      // Narrow mouth -> rejected
      final narrow = evaluateFerSmile(
        probs: [0.01, 0.01, 0.01, 0.85, 0.08, 0.02, 0.02],
        happyEma: 0.85,
        mouthWidthRatio: 0.20,
        config: cfg,
      );
      expect(narrow.isGenuine, isFalse);
      expect(narrow.statusHint, 'Smile wider');

      // Genuine happy smile -> accepted
      final happy = evaluateFerSmile(
        probs: [0.01, 0.01, 0.01, 0.82, 0.10, 0.02, 0.03],
        happyEma: 0.72,
        mouthWidthRatio: 0.31,
        config: cfg,
      );
      expect(happy.isGenuine, isTrue);
      expect(happy.statusHint, 'Smile confirmed - hold');
    });
  });
}
