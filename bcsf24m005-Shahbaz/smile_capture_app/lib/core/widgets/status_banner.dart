import 'package:material_ui/material_ui.dart';

import '../../features/capture/domain/smile_trigger.dart';
import '../theme/app_theme.dart';
import '../tokens/app_tokens.dart';

/// Semantic visual tones for [StatusPill] matching the Figma state palette.
enum StatusPillTone {
  idle,
  ready,
  smileLocked,
  captured,
  warning,
  error,
}

/// Reusable Figma pill badge with a leading status dot and high-contrast label.
class StatusPill extends StatelessWidget {
  const StatusPill({
    super.key,
    required this.label,
    required this.tone,
    this.backgroundColor,
    this.borderColor,
    this.dotColor,
    this.textColor,
    this.compact = false,
  });

  final String label;
  final StatusPillTone tone;
  final Color? backgroundColor;
  final Color? borderColor;
  final Color? dotColor;
  final Color? textColor;
  final bool compact;

  ({Color bg, Color dot, Color fg, Color? border}) _resolve(
    SmileTokens tokens,
  ) {
    final defaults = switch (tone) {
      StatusPillTone.idle => (
          bg: tokens.surface,
          dot: tokens.textMuted,
          fg: tokens.textPrimary,
          border: tokens.borderSubtle.withValues(alpha: 0.4),
        ),
      StatusPillTone.ready => (
          bg: tokens.brandSoft,
          dot: tokens.brand,
          fg: tokens.textPrimary,
          border: tokens.brand.withValues(alpha: 0.35),
        ),
      StatusPillTone.smileLocked => (
          bg: tokens.brandDeep,
          dot: tokens.brand,
          fg: tokens.textPrimary,
          border: tokens.brand.withValues(alpha: 0.65),
        ),
      StatusPillTone.captured => (
          bg: tokens.brand,
          dot: tokens.inkOnBrand,
          fg: tokens.inkOnBrand,
          border: null,
        ),
      StatusPillTone.warning => (
          bg: tokens.warningSoft,
          dot: tokens.warning,
          fg: tokens.textPrimary,
          border: tokens.warning.withValues(alpha: 0.5),
        ),
      StatusPillTone.error => (
          bg: tokens.dangerSoft,
          dot: tokens.danger,
          fg: tokens.textPrimary,
          border: tokens.danger.withValues(alpha: 0.5),
        ),
    };

    return (
      bg: backgroundColor ?? defaults.bg,
      dot: dotColor ?? defaults.dot,
      fg: textColor ?? defaults.fg,
      border: borderColor ?? defaults.border,
    );
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final colors = _resolve(tokens);

    return AnimatedContainer(
      duration: const Duration(milliseconds: 160),
      padding: EdgeInsets.symmetric(
        horizontal: compact ? AppSpacing.md12 : AppSpacing.md12 + 2,
        vertical: compact ? 7 : AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: colors.bg,
        borderRadius: BorderRadius.circular(AppRadius.pill),
        border: colors.border != null
            ? Border.all(color: colors.border!, width: AppSizing.borderThin)
            : null,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 7,
            height: 7,
            decoration: BoxDecoration(
              color: colors.dot,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 7),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: AppTypography.label.copyWith(color: colors.fg),
            ),
          ),
        ],
      ),
    );
  }
}

/// Resolves header, viewport, and guidance pill state from live capture signals.
abstract final class SmileStatusResolver {
  static ({String label, StatusPillTone tone}) headerStatus({
    required bool isCameraReady,
    required TriggerTick tick,
    required bool autoSmileEnabled,
    String? errorMessage,
  }) {
    if (errorMessage != null) {
      return (label: 'Camera error', tone: StatusPillTone.error);
    }
    if (!isCameraReady) {
      return (label: 'Starting...', tone: StatusPillTone.idle);
    }
    if (!autoSmileEnabled) {
      return (label: 'Camera ready', tone: StatusPillTone.ready);
    }
    return switch (tick.phase) {
      TriggerPhase.idle => (label: 'Camera ready', tone: StatusPillTone.ready),
      TriggerPhase.lowLight => (
          label: 'Low light',
          tone: StatusPillTone.warning,
        ),
      TriggerPhase.noFace => (
          label: 'Camera ready',
          tone: StatusPillTone.ready,
        ),
      TriggerPhase.faceReady => (
          label: 'Face detected',
          tone: StatusPillTone.ready,
        ),
      TriggerPhase.smiling => (
          label: 'Smile locked',
          tone: StatusPillTone.smileLocked,
        ),
      TriggerPhase.captured => (
          label: 'Captured',
          tone: StatusPillTone.captured,
        ),
    };
  }

  static ({String label, StatusPillTone tone}) viewportStatus({
    required bool isCameraReady,
    required TriggerTick tick,
    required bool autoSmileEnabled,
    required int requiredFrames,
    String? errorMessage,
  }) {
    if (errorMessage != null) {
      return (label: errorMessage, tone: StatusPillTone.error);
    }
    if (!isCameraReady) {
      return (label: 'Initializing camera...', tone: StatusPillTone.idle);
    }
    if (tick.phase == TriggerPhase.idle && tick.cooldownLeft > Duration.zero) {
      final secs = (tick.cooldownLeft.inMilliseconds / 1000).ceil();
      return (
        label: 'Photo saved · Ready in ${secs}s',
        tone: StatusPillTone.ready,
      );
    }
    if (!autoSmileEnabled) {
      return (
        label: 'Auto-Smile Off · Manual shutter',
        tone: StatusPillTone.idle,
      );
    }
    return switch (tick.phase) {
      TriggerPhase.idle => (
          label: 'Camera ready · Awaiting face',
          tone: StatusPillTone.idle,
        ),
      TriggerPhase.lowLight => (
          label: 'Low light · Move to brighter spot',
          tone: StatusPillTone.warning,
        ),
      TriggerPhase.noFace => (
          label: 'Camera ready · Awaiting face',
          tone: StatusPillTone.idle,
        ),
      TriggerPhase.faceReady => (
          label: 'Face detected · Smile to snap',
          tone: StatusPillTone.ready,
        ),
      TriggerPhase.smiling => (
          label: 'Hold smile · ${tick.holdCount}/$requiredFrames',
          tone: StatusPillTone.smileLocked,
        ),
      TriggerPhase.captured => (
          label: 'Smile Locked · Capturing...',
          tone: StatusPillTone.captured,
        ),
    };
  }

  static ({String label, StatusPillTone tone}) guidanceStatus({
    required bool isCameraReady,
    required TriggerTick tick,
    required bool autoSmileEnabled,
    String? errorMessage,
  }) {
    if (errorMessage != null) {
      return (
        label: 'Check camera permission',
        tone: StatusPillTone.error,
      );
    }
    if (!isCameraReady) {
      return (label: 'Preparing camera feed...', tone: StatusPillTone.idle);
    }
    if (!autoSmileEnabled) {
      return (
        label: 'Tap white shutter to snap',
        tone: StatusPillTone.ready,
      );
    }
    return switch (tick.phase) {
      TriggerPhase.lowLight => (
          label: 'Low lighting · Face dark',
          tone: StatusPillTone.warning,
        ),
      TriggerPhase.noFace => (
          label: 'Align face inside ring',
          tone: StatusPillTone.idle,
        ),
      _ => (
          label: tick.statusHint ?? 'Good lighting · Face centered',
          tone: StatusPillTone.ready,
        ),
    };
  }
}

/// Top viewport pill inside the framed camera preview.
class ViewportStatusPill extends StatelessWidget {
  const ViewportStatusPill({
    super.key,
    required this.isCameraReady,
    required this.tick,
    required this.autoSmileEnabled,
    required this.requiredFrames,
    this.errorMessage,
  });

  final bool isCameraReady;
  final TriggerTick tick;
  final bool autoSmileEnabled;
  final int requiredFrames;
  final String? errorMessage;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final resolved = SmileStatusResolver.viewportStatus(
      isCameraReady: isCameraReady,
      tick: tick,
      autoSmileEnabled: autoSmileEnabled,
      requiredFrames: requiredFrames,
      errorMessage: errorMessage,
    );

    return StatusPill(
      label: resolved.label,
      tone: resolved.tone,
      compact: true,
      backgroundColor: resolved.tone == StatusPillTone.error
          ? tokens.dangerSoft.withValues(alpha: 0.92)
          : tokens.overlayPill,
      borderColor: resolved.tone == StatusPillTone.smileLocked ||
              resolved.tone == StatusPillTone.captured
          ? tokens.brand.withValues(alpha: 0.7)
          : tokens.borderSubtle.withValues(alpha: 0.45),
    );
  }
}

/// Bottom viewport lighting and face-centering guidance pill.
class GuidancePill extends StatelessWidget {
  const GuidancePill({
    super.key,
    required this.label,
    this.tone = StatusPillTone.ready,
  });

  final String label;
  final StatusPillTone tone;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    return StatusPill(
      label: label,
      tone: tone,
      compact: true,
      backgroundColor: tone == StatusPillTone.warning
          ? tokens.warningSoft.withValues(alpha: 0.92)
          : tone == StatusPillTone.error
              ? tokens.dangerSoft.withValues(alpha: 0.92)
              : tokens.guidanceBackground.withValues(alpha: 0.94),
      borderColor: tokens.brandSoft.withValues(alpha: 0.8),
    );
  }
}

/// Backwards-compatible wrapper for [ViewportStatusPill].
class StatusBanner extends StatelessWidget {
  const StatusBanner({
    super.key,
    required this.tick,
    required this.autoSmileEnabled,
    required this.requiredFrames,
    this.isCameraReady = true,
  });

  final TriggerTick tick;
  final bool autoSmileEnabled;
  final int requiredFrames;
  final bool isCameraReady;

  @override
  Widget build(BuildContext context) {
    return ViewportStatusPill(
      isCameraReady: isCameraReady,
      tick: tick,
      autoSmileEnabled: autoSmileEnabled,
      requiredFrames: requiredFrames,
    );
  }
}
