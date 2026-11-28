import 'package:material_ui/material_ui.dart';

import '../../features/capture/domain/smile_trigger.dart';
import '../theme/app_theme.dart';
import '../tokens/app_tokens.dart';

/// Top HUD status pill communicating real-time detection and lighting cues.
class StatusBanner extends StatelessWidget {
  const StatusBanner({
    super.key,
    required this.tick,
    required this.autoSmileEnabled,
    required this.requiredFrames,
  });

  final TriggerTick tick;
  final bool autoSmileEnabled;
  final int requiredFrames;

  ({String message, Color dotColor, Color bgColor, Color borderColor})
      _resolveVisuals(SmileTokens tokens) {
    if (!autoSmileEnabled) {
      return (
        message: 'Auto-Smile Off',
        dotColor: tokens.textMuted,
        bgColor: tokens.panel.withValues(alpha: 0.9),
        borderColor: tokens.borderSubtle,
      );
    }

    if (tick.phase == TriggerPhase.idle && tick.cooldownLeft > Duration.zero) {
      final secs = (tick.cooldownLeft.inMilliseconds / 1000).ceil();
      return (
        message: 'Saved! Wait ${secs}s',
        dotColor: tokens.brand,
        bgColor: tokens.brandSoft.withValues(alpha: 0.92),
        borderColor: tokens.brand.withValues(alpha: 0.5),
      );
    }

    return switch (tick.phase) {
      TriggerPhase.idle => (
          message: 'Auto-Smile Off',
          dotColor: tokens.textMuted,
          bgColor: tokens.panel.withValues(alpha: 0.9),
          borderColor: tokens.borderSubtle,
        ),
      TriggerPhase.lowLight => (
          message: 'Move to brighter light',
          dotColor: tokens.warning,
          bgColor: tokens.warningSoft.withValues(alpha: 0.92),
          borderColor: tokens.warning.withValues(alpha: 0.55),
        ),
      TriggerPhase.noFace => (
          message: 'Center your face in the circle',
          dotColor: tokens.textMuted,
          bgColor: tokens.panel.withValues(alpha: 0.9),
          borderColor: tokens.borderSubtle,
        ),
      TriggerPhase.faceReady => (
          message: tick.statusHint ?? 'Good Lighting • Face Centered',
          dotColor: tokens.brand,
          bgColor: tokens.panel.withValues(alpha: 0.9),
          borderColor: tokens.brand.withValues(alpha: 0.45),
        ),
      TriggerPhase.smiling => (
          message: 'Hold your smile... (${tick.holdCount}/$requiredFrames)',
          dotColor: tokens.brand,
          bgColor: tokens.brandSoft.withValues(alpha: 0.95),
          borderColor: tokens.brand,
        ),
      TriggerPhase.captured => (
          message: 'Smile Locked! Capturing...',
          dotColor: tokens.brand,
          bgColor: tokens.brandSoft,
          borderColor: tokens.brand,
        ),
    };
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final visuals = _resolveVisuals(tokens);

    return AnimatedContainer(
      duration: const Duration(milliseconds: 160),
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm + 2,
      ),
      decoration: BoxDecoration(
        color: visuals.bgColor,
        borderRadius: BorderRadius.circular(AppRadius.pill),
        border: Border.all(color: visuals.borderColor, width: 1.2),
        boxShadow: [
          BoxShadow(
            color: tokens.background.withValues(alpha: 0.45),
            blurRadius: 12,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(
              color: visuals.dotColor,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Flexible(
            child: Text(
              visuals.message,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: tokens.textPrimary,
                    fontWeight: FontWeight.w600,
                  ),
            ),
          ),
        ],
      ),
    );
  }
}
