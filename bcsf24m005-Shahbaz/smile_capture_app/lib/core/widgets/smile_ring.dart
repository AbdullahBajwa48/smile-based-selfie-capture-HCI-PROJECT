import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../features/capture/domain/smile_result.dart';
import '../../features/capture/domain/smile_trigger.dart';
import '../theme/app_theme.dart';

/// Animated circular progress ring that frames the user's face and fills
/// smoothly as consecutive smile frames are held.
class SmileRing extends StatelessWidget {
  const SmileRing({
    super.key,
    required this.phase,
    required this.progress,
    this.faceBox,
    this.size = 250,
  });

  final TriggerPhase phase;
  final double progress;
  final FaceBox? faceBox;
  final double size;

  Color _ringColor(SmileTokens tokens) {
    return switch (phase) {
      TriggerPhase.idle => tokens.textMuted.withValues(alpha: 0.45),
      TriggerPhase.lowLight => tokens.warning,
      TriggerPhase.noFace => tokens.textMuted.withValues(alpha: 0.55),
      TriggerPhase.faceReady => tokens.brand.withValues(alpha: 0.65),
      TriggerPhase.smiling => tokens.brand,
      TriggerPhase.captured => tokens.brand,
    };
  }

  Color _trackColor(SmileTokens tokens) {
    return switch (phase) {
      TriggerPhase.lowLight => tokens.warningSoft,
      TriggerPhase.faceReady ||
      TriggerPhase.smiling ||
      TriggerPhase.captured =>
        tokens.brandSoft.withValues(alpha: 0.85),
      _ => tokens.surface.withValues(alpha: 0.65),
    };
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final activeColor = _ringColor(tokens);
    final trackColor = _trackColor(tokens);

    return LayoutBuilder(
      builder: (context, constraints) {
        final maxW = constraints.maxWidth;
        final maxH = constraints.maxHeight;

        // Default centered ergonomic selfie circle; gently tracks detected face
        // when available so the ring stays stable rather than jittering.
        double targetSize = size.clamp(160.0, math.min(maxW, maxH) * 0.78);
        double centerX = maxW / 2;
        double centerY = maxH * 0.44;

        final box = faceBox;
        if (box != null &&
            box.width > 0.05 &&
            box.height > 0.05 &&
            phase != TriggerPhase.noFace &&
            phase != TriggerPhase.lowLight) {
          final faceSpan = math.max(box.width * maxW, box.height * maxH);
          targetSize = (faceSpan * 1.38).clamp(170.0, math.min(maxW, maxH) * 0.82);
          centerX = ((box.left + box.width / 2) * maxW)
              .clamp(targetSize / 2 + 12, maxW - targetSize / 2 - 12);
          centerY = ((box.top + box.height / 2) * maxH)
              .clamp(targetSize / 2 + 24, maxH - targetSize / 2 - 24);
        }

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
                tween: Tween<double>(end: progress.clamp(0.0, 1.0)),
                duration: const Duration(milliseconds: 150),
                curve: Curves.easeOut,
                builder: (context, animatedProgress, _) {
                  return CustomPaint(
                    painter: _SmileRingPainter(
                      progress: animatedProgress,
                      activeColor: activeColor,
                      trackColor: trackColor,
                      strokeWidth: phase == TriggerPhase.smiling ||
                              phase == TriggerPhase.captured
                          ? 6.0
                          : 4.0,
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
    required this.strokeWidth,
  });

  final double progress;
  final Color activeColor;
  final Color trackColor;
  final double strokeWidth;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final radius = (math.min(size.width, size.height) - strokeWidth) / 2;

    final trackPaint = Paint()
      ..color = trackColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth;

    canvas.drawCircle(center, radius, trackPaint);

    if (progress > 0) {
      final activePaint = Paint()
        ..color = activeColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = strokeWidth
        ..strokeCap = StrokeCap.round;

      final sweepAngle = 2 * math.pi * progress;
      canvas.drawArc(
        Rect.fromCircle(center: center, radius: radius),
        -math.pi / 2,
        sweepAngle,
        false,
        activePaint,
      );
    } else {
      // Subtle guide ring outline when waiting for a smile.
      final guidePaint = Paint()
        ..color = activeColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.0;
      canvas.drawCircle(center, radius, guidePaint);
    }
  }

  @override
  bool shouldRepaint(covariant _SmileRingPainter oldDelegate) {
    return oldDelegate.progress != progress ||
        oldDelegate.activeColor != activeColor ||
        oldDelegate.trackColor != trackColor ||
        oldDelegate.strokeWidth != strokeWidth;
  }
}
