import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../features/capture/domain/smile_result.dart';
import '../../features/capture/domain/smile_trigger.dart';
import '../theme/app_theme.dart';
import '../tokens/app_tokens.dart';

/// Figma-aligned 190x190 face guide ring (`8px` border, translucent green fill)
/// that frames the detected face and displays a circular loading sweep when
/// smiling to trigger capture.
class SmileRing extends StatelessWidget {
  const SmileRing({
    super.key,
    required this.phase,
    required this.progress,
    this.faceBox,
    this.size = AppSizing.faceGuideRing,
  });

  final TriggerPhase phase;
  final double progress;
  final FaceBox? faceBox;
  final double size;

  Color _activeColor(SmileTokens tokens) {
    return switch (phase) {
      TriggerPhase.idle => tokens.textMuted.withValues(alpha: 0.65),
      TriggerPhase.lowLight => tokens.warning,
      TriggerPhase.noFace => tokens.brand.withValues(alpha: 0.55),
      TriggerPhase.faceReady => tokens.brand,
      TriggerPhase.smiling => tokens.brand,
      TriggerPhase.captured => tokens.brand,
    };
  }

  Color _trackColor(SmileTokens tokens) {
    return switch (phase) {
      TriggerPhase.lowLight => tokens.warningSoft.withValues(alpha: 0.9),
      TriggerPhase.smiling => tokens.brandDeep.withValues(alpha: 0.85),
      TriggerPhase.captured => tokens.brand,
      TriggerPhase.faceReady => tokens.brand.withValues(alpha: 0.85),
      _ => tokens.brand.withValues(alpha: 0.45),
    };
  }

  Color _fillColor(SmileTokens tokens) {
    return switch (phase) {
      TriggerPhase.lowLight => tokens.warningSoft.withValues(alpha: 0.25),
      TriggerPhase.noFace || TriggerPhase.idle =>
        tokens.ringFill.withValues(alpha: 0.25),
      _ => tokens.ringFill,
    };
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final activeColor = _activeColor(tokens);
    final trackColor = _trackColor(tokens);
    final fillColor = _fillColor(tokens);

    return LayoutBuilder(
      builder: (context, constraints) {
        final maxW = constraints.maxWidth;
        final maxH = constraints.maxHeight;

        final maxAllowed = math.max(120.0, math.min(maxW, maxH) * 0.78);
        double targetSize = size.clamp(120.0, maxAllowed);
        double centerX = maxW / 2;
        double centerY = maxH / 2;

        final box = faceBox;
        if (box != null &&
            box.width > 0.05 &&
            box.height > 0.05 &&
            phase != TriggerPhase.noFace &&
            phase != TriggerPhase.lowLight) {
          final faceSpan = math.max(box.width * maxW, box.height * maxH);
          targetSize = (faceSpan * 1.32).clamp(150.0, maxAllowed);
          centerX = ((box.left + box.width / 2) * maxW)
              .clamp(targetSize / 2 + 12, maxW - targetSize / 2 - 12);
          centerY = ((box.top + box.height / 2) * maxH)
              .clamp(targetSize / 2 + 32, maxH - targetSize / 2 - 32);
        }

        final targetProgress = phase == TriggerPhase.captured
            ? 1.0
            : progress.clamp(0.0, 1.0);

        return Stack(
          children: [
            AnimatedPositioned(
              duration: const Duration(milliseconds: 180),
              curve: Curves.easeOutCubic,
              left: centerX - targetSize / 2,
              top: centerY - targetSize / 2,
              width: targetSize,
              height: targetSize,
              child: TweenAnimationBuilder<double>(
                tween: Tween<double>(end: targetProgress),
                duration: const Duration(milliseconds: 150),
                curve: Curves.easeOut,
                builder: (context, animatedProgress, _) {
                  return CustomPaint(
                    painter: _SmileRingPainter(
                      progress: animatedProgress,
                      activeColor: activeColor,
                      trackColor: trackColor,
                      fillColor: fillColor,
                      highlightColor: tokens.textPrimary.withValues(alpha: 0.75),
                      strokeWidth: AppSizing.ringStroke,
                      isSmiling: phase == TriggerPhase.smiling ||
                          phase == TriggerPhase.captured,
                    ),
                  );
                },
              ),
            ),
          ],
        );
      },
    );
  }
}

class _SmileRingPainter extends CustomPainter {
  const _SmileRingPainter({
    required this.progress,
    required this.activeColor,
    required this.trackColor,
    required this.fillColor,
    required this.highlightColor,
    required this.strokeWidth,
    required this.isSmiling,
  });

  final double progress;
  final Color activeColor;
  final Color trackColor;
  final Color fillColor;
  final Color highlightColor;
  final double strokeWidth;
  final bool isSmiling;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final radius = (math.min(size.width, size.height) - strokeWidth) / 2;

    // Translucent interior tint matching Figma `hsba(169, 58%, 23%, 1)`.
    final fillPaint = Paint()
      ..color = fillColor
      ..style = PaintingStyle.fill;
    canvas.drawCircle(center, radius - strokeWidth / 2, fillPaint);

    // Base 8px circular guide border.
    final trackPaint = Paint()
      ..color = trackColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth;
    canvas.drawCircle(center, radius, trackPaint);

    // Circular loading sweep when user holds a smile.
    if (progress > 0 && isSmiling) {
      final activePaint = Paint()
        ..color = activeColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = strokeWidth
        ..strokeCap = StrokeCap.round;

      final sweepAngle = 2 * math.pi * progress;
      final rect = Rect.fromCircle(center: center, radius: radius);
      canvas.drawArc(rect, -math.pi / 2, sweepAngle, false, activePaint);

      // Subtle leading tip highlight for clear circular loading feedback.
      if (progress < 0.99) {
        final tipAngle = -math.pi / 2 + sweepAngle;
        final tipOffset = Offset(
          center.dx + radius * math.cos(tipAngle),
          center.dy + radius * math.sin(tipAngle),
        );
        final tipPaint = Paint()
          ..color = highlightColor
          ..style = PaintingStyle.fill;
        canvas.drawCircle(tipOffset, strokeWidth * 0.32, tipPaint);
      }
    }
  }

  @override
  bool shouldRepaint(covariant _SmileRingPainter oldDelegate) {
    return oldDelegate.progress != progress ||
        oldDelegate.activeColor != activeColor ||
        oldDelegate.trackColor != trackColor ||
        oldDelegate.fillColor != fillColor ||
        oldDelegate.highlightColor != highlightColor ||
        oldDelegate.strokeWidth != strokeWidth ||
        oldDelegate.isSmiling != isSmiling;
  }
}
