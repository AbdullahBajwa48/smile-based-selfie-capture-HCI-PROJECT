import 'package:flutter_test/flutter_test.dart';
import 'package:smile_capture_app/features/capture/domain/smile_result.dart';
import 'package:smile_capture_app/features/capture/domain/smile_trigger.dart';

void main() {
  group('SmileTrigger', () {
    final baseTime = DateTime(2026, 11, 29, 1, 0, 0);

    SmileTrigger createTrigger() => SmileTrigger(
          requiredFrames: 6,
          cooldown: const Duration(seconds: 3),
          frameDecayStep: 1,
        );

    test('returns idle and clears hold when Auto-Smile is off', () {
      final trigger = createTrigger();

      trigger.push(
        result: const SmileResult(faceFound: true, smileFound: true),
        autoSmileEnabled: true,
        now: baseTime,
      );

      final offTick = trigger.push(
        result: const SmileResult(faceFound: true, smileFound: true),
        autoSmileEnabled: false,
        now: baseTime.add(const Duration(milliseconds: 100)),
      );

      expect(offTick.phase, TriggerPhase.idle);
      expect(offTick.holdCount, 0);
      expect(offTick.progress, 0.0);
      expect(offTick.shouldCapture, isFalse);
    });

    test('maps lowLight and noFace accurately', () {
      final trigger = createTrigger();

      final lowLightTick = trigger.push(
        result: const SmileResult.noFace(isLowLight: true),
        autoSmileEnabled: true,
        now: baseTime,
      );
      expect(lowLightTick.phase, TriggerPhase.lowLight);
      expect(lowLightTick.progress, 0.0);

      final noFaceTick = trigger.push(
        result: const SmileResult.noFace(isLowLight: false),
        autoSmileEnabled: true,
        now: baseTime.add(const Duration(milliseconds: 50)),
      );
      expect(noFaceTick.phase, TriggerPhase.noFace);
      expect(noFaceTick.progress, 0.0);
    });

    test('accumulates 6 smile frames, captures, and enforces 3s cooldown', () {
      final trigger = createTrigger();

      for (var i = 1; i <= 5; i++) {
        final tick = trigger.push(
          result: const SmileResult(faceFound: true, smileFound: true),
          autoSmileEnabled: true,
          now: baseTime.add(Duration(milliseconds: i * 100)),
        );
        expect(tick.phase, TriggerPhase.smiling);
        expect(tick.holdCount, i);
        expect(tick.progress, closeTo(i / 6, 1e-9));
        expect(tick.shouldCapture, isFalse);
      }

      final captureTime = baseTime.add(const Duration(milliseconds: 600));
      final snapTick = trigger.push(
        result: const SmileResult(faceFound: true, smileFound: true),
        autoSmileEnabled: true,
        now: captureTime,
      );
      expect(snapTick.phase, TriggerPhase.captured);
      expect(snapTick.progress, 1.0);
      expect(snapTick.shouldCapture, isTrue);

      // Inside 3.0s cooldown: smiles are ignored.
      final coolingTick = trigger.push(
        result: const SmileResult(faceFound: true, smileFound: true),
        autoSmileEnabled: true,
        now: captureTime.add(const Duration(seconds: 1)),
      );
      expect(coolingTick.phase, TriggerPhase.idle);
      expect(coolingTick.shouldCapture, isFalse);
      expect(coolingTick.cooldownLeft, const Duration(seconds: 2));

      // After 3.0s cooldown expires: smiles accumulate again.
      final resumedTick = trigger.push(
        result: const SmileResult(faceFound: true, smileFound: true),
        autoSmileEnabled: true,
        now: captureTime.add(const Duration(seconds: 3)),
      );
      expect(resumedTick.phase, TriggerPhase.smiling);
      expect(resumedTick.holdCount, 1);
    });

    test('decays hold count smoothly when face is present without smile', () {
      final trigger = createTrigger();

      for (var i = 0; i < 3; i++) {
        trigger.push(
          result: const SmileResult(faceFound: true, smileFound: true),
          autoSmileEnabled: true,
          now: baseTime.add(Duration(milliseconds: i * 50)),
        );
      }

      final decayTick = trigger.push(
        result: const SmileResult(faceFound: true, smileFound: false),
        autoSmileEnabled: true,
        now: baseTime.add(const Duration(milliseconds: 200)),
      );

      expect(decayTick.phase, TriggerPhase.faceReady);
      expect(decayTick.holdCount, 2);
      expect(decayTick.progress, closeTo(2 / 6, 1e-9));
    });
  });
}
