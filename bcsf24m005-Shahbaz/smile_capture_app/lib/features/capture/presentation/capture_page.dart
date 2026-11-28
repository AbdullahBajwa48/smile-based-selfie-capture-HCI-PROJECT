import 'dart:io';

import 'package:camera/camera.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/detection_config.dart';
import '../../../core/di/providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/tokens/app_tokens.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/flash_overlay.dart';
import '../../../core/widgets/smile_ring.dart';
import '../../../core/widgets/status_banner.dart';
import 'capture_controller.dart';

/// Live selfie capture screen with top status banner, animated progress ring,
/// shutter flash, and thumb-friendly bottom controls.
class CapturePage extends ConsumerWidget {
  const CapturePage({super.key});

  Future<void> _openPreview(
    BuildContext context,
    WidgetRef ref,
    String imagePath,
    bool savedToGallery,
  ) async {
    await context.push(
      '/preview',
      extra: PreviewArgs(
        imagePath: imagePath,
        savedToGallery: savedToGallery,
      ),
    );
    if (context.mounted) {
      await ref.read(captureControllerProvider.notifier).resumeStream();
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(captureControllerProvider);
    final controller = ref.read(captureControllerProvider.notifier);
    final cameraController = ref.watch(cameraServiceProvider).controller;
    final tokens = context.tokens;

    // Automatically open Retake/Share preview when a new photo snaps.
    ref.listen<int>(
      captureControllerProvider.select((s) => s.capturedCount),
      (prev, next) {
        if (prev != null && next > prev) {
          final current = ref.read(captureControllerProvider);
          final path = current.lastCapturedPath;
          if (path != null && context.mounted) {
            _openPreview(context, ref, path, current.savedToGallery);
          }
        }
      },
    );

    return Scaffold(
      backgroundColor: tokens.background,
      body: Stack(
        fit: StackFit.expand,
        children: [
          // 1. Live camera preview
          if (state.isCameraReady &&
              cameraController != null &&
              cameraController.value.isInitialized)
            _CameraViewport(controller: cameraController)
          else
            Center(
              child: CircularProgressIndicator(color: tokens.brand),
            ),

          // 2. Animated face/smile progress ring overlay
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.only(top: 64, bottom: 136),
              child: SmileRing(
                phase: state.tick.phase,
                progress: state.tick.progress,
                faceBox: state.tick.faceBox,
              ),
            ),
          ),

          // 3. Top status pill + optional error toast
          SafeArea(
            child: Align(
              alignment: Alignment.topCenter,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.md,
                  AppSpacing.md,
                  AppSpacing.md,
                  0,
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    StatusBanner(
                      tick: state.tick,
                      autoSmileEnabled: state.autoSmileEnabled,
                      requiredFrames: DetectionConfig.current.requiredSmileFrames,
                    ),
                    if (state.errorMessage != null) ...[
                      const SizedBox(height: AppSpacing.sm),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.md,
                          vertical: AppSpacing.sm,
                        ),
                        decoration: BoxDecoration(
                          color: tokens.dangerSoft.withValues(alpha: 0.94),
                          borderRadius: BorderRadius.circular(AppRadius.md),
                          border: Border.all(
                            color: tokens.danger.withValues(alpha: 0.6),
                          ),
                        ),
                        child: Text(
                          state.errorMessage!,
                          textAlign: TextAlign.center,
                          style: Theme.of(context)
                              .textTheme
                              .labelMedium
                              ?.copyWith(color: tokens.danger),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),

          // 4. Thumb-friendly bottom controls bar
          Align(
            alignment: Alignment.bottomCenter,
            child: Container(
              width: double.infinity,
              padding: EdgeInsets.fromLTRB(
                AppSpacing.lg,
                AppSpacing.md,
                AppSpacing.lg,
                MediaQuery.paddingOf(context).bottom + AppSpacing.md,
              ),
              decoration: BoxDecoration(
                color: tokens.panel.withValues(alpha: 0.92),
                border: Border(top: BorderSide(color: tokens.borderSubtle)),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  CameraIconButton(
                    icon: Icons.flip_camera_android_rounded,
                    label: 'Flip',
                    onPressed:
                        state.canFlipCamera ? controller.flipCamera : null,
                  ),
                  ShutterButton(
                    isBusy: state.isCapturing,
                    onPressed: controller.captureManual,
                  ),
                  CameraIconButton(
                    icon: state.autoSmileEnabled
                        ? Icons.sentiment_satisfied_alt_rounded
                        : Icons.sentiment_neutral_rounded,
                    label: state.autoSmileEnabled ? 'Auto On' : 'Auto Off',
                    isActive: state.autoSmileEnabled,
                    onPressed: controller.toggleAutoSmile,
                  ),
                ],
              ),
            ),
          ),

          // Optional quick thumbnail badge for last captured selfie
          if (state.lastCapturedPath != null)
            Positioned(
              right: AppSpacing.md,
              bottom: MediaQuery.paddingOf(context).bottom + 128,
              child: GestureDetector(
                onTap: () => _openPreview(
                  context,
                  ref,
                  state.lastCapturedPath!,
                  state.savedToGallery,
                ),
                child: Container(
                  width: 52,
                  height: 52,
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(color: tokens.brand, width: 2),
                    image: DecorationImage(
                      image: FileImage(File(state.lastCapturedPath!)),
                      fit: BoxFit.cover,
                    ),
                  ),
                ),
              ),
            ),

          // 5. Capture flash overlay
          FlashOverlay(visible: state.flashVisible),
        ],
      ),
    );
  }
}

class _CameraViewport extends StatelessWidget {
  const _CameraViewport({required this.controller});

  final CameraController controller;

  @override
  Widget build(BuildContext context) {
    final previewSize = controller.value.previewSize;
    if (previewSize == null) {
      return CameraPreview(controller);
    }

    return SizedBox.expand(
      child: FittedBox(
        fit: BoxFit.cover,
        child: SizedBox(
          // Camera previewSize is reported in landscape sensor dimensions.
          width: previewSize.height,
          height: previewSize.width,
          child: CameraPreview(controller),
        ),
      ),
    );
  }
}

/// Route argument bundle passed to [PreviewPage].
class PreviewArgs {
  const PreviewArgs({
    required this.imagePath,
    required this.savedToGallery,
  });

  final String imagePath;
  final bool savedToGallery;
}
