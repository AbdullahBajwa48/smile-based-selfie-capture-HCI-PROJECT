import 'smile_result.dart';

/// UI & capture states mapped directly from the Spec Sheet contract.
enum TriggerPhase {
  idle,
  lowLight,
  noFace,
  faceReady,
  smiling,
  captured,
}

/// Immutable output emitted by [SmileTrigger] on every analyzed frame.
class TriggerTick {
  const TriggerTick({
    required this.phase,
    required this.holdCount,
    required this.progress,
    required this.shouldCapture,
    this.cooldownLeft = Duration.zero,
    this.faceBox,
    this.statusHint,
  });

  final TriggerPhase phase;
  final int holdCount;
  final double progress;
  final bool shouldCapture;
  final Duration cooldownLeft;
  final FaceBox? faceBox;
  final String? statusHint;
}

/// Stateful, detector-agnostic frame-hold and cooldown state machine.
///
/// Works identically with Haar cascades, mock detectors, or future FER models.
class SmileTrigger {
  SmileTrigger({
    required this.requiredFrames,
    required this.cooldown,
    this.frameDecayStep = 1,
  }) : assert(requiredFrames > 0, 'requiredFrames must be positive');

  final int requiredFrames;
  final Duration cooldown;
  final int frameDecayStep;

  int _holdCount = 0;
  DateTime? _lastCapture;

  /// Evaluates a [SmileResult] and returns the next [TriggerTick].
  TriggerTick push({
    required SmileResult result,
    required bool autoSmileEnabled,
    required DateTime now,
  }) {
    if (!autoSmileEnabled) {
      _holdCount = 0;
      return TriggerTick(
        phase: TriggerPhase.idle,
        holdCount: 0,
        progress: 0.0,
        shouldCapture: false,
        faceBox: result.faceBox,
      );
    }

    if (_lastCapture != null) {
      final elapsed = now.difference(_lastCapture!);
      if (elapsed < cooldown) {
        _holdCount = 0;
        return TriggerTick(
          phase: TriggerPhase.idle,
          holdCount: 0,
          progress: 0.0,
          shouldCapture: false,
          cooldownLeft: cooldown - elapsed,
          faceBox: result.faceBox,
        );
      }
    }

    if (!result.faceFound) {
      _holdCount = 0;
      return TriggerTick(
        phase: result.isLowLight ? TriggerPhase.lowLight : TriggerPhase.noFace,
        holdCount: 0,
        progress: 0.0,
        shouldCapture: false,
      );
    }

    if (!result.smileFound) {
      _holdCount = (_holdCount - frameDecayStep).clamp(0, requiredFrames);
      return TriggerTick(
        phase: TriggerPhase.faceReady,
        holdCount: _holdCount,
        progress: _holdCount / requiredFrames,
        shouldCapture: false,
        faceBox: result.faceBox,
        statusHint: result.statusHint,
      );
    }

    _holdCount++;
    if (_holdCount >= requiredFrames) {
      _holdCount = 0;
      _lastCapture = now;
      return TriggerTick(
        phase: TriggerPhase.captured,
        holdCount: requiredFrames,
        progress: 1.0,
        shouldCapture: true,
        cooldownLeft: cooldown,
        faceBox: result.faceBox,
      );
    }

    return TriggerTick(
      phase: TriggerPhase.smiling,
      holdCount: _holdCount,
      progress: _holdCount / requiredFrames,
      shouldCapture: false,
      faceBox: result.faceBox,
      statusHint: result.statusHint,
    );
  }

  /// Marks a manual capture so automatic triggers respect the cooldown window.
  void markExternalCapture(DateTime now) {
    _holdCount = 0;
    _lastCapture = now;
  }

  /// Clears accumulated hold frames without altering cooldown state.
  void resetHold() {
    _holdCount = 0;
  }
}
