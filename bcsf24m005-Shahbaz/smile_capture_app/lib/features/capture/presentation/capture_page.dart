import 'package:camera/camera.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/di/providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/tokens/app_tokens.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_header.dart';
import '../../../core/widgets/flash_overlay.dart';
import '../../../core/widgets/recent_captures_strip.dart';
import '../../../core/widgets/smile_ring.dart';
import '../../../core/widgets/status_banner.dart';
import 'capture_controller.dart';

/// Main live capture screen styled strictly after the Figma mobile template:
/// Top header + status pill, framed live preview with 190px smile ring and
/// guidance pills, Auto-Smile toggle + manual shutter, Capture actions card,
/// and Recent captures strip with Undo.
class CapturePage extends ConsumerWidget {
  const CapturePage({super.key});

  Future<void> _openShotPreview(
    BuildContext context,
    WidgetRef ref,
    CapturedShot shot,
  ) async {
    await context.push(
      '/preview',
      extra: PreviewArgs(
        imagePath: shot.path,
        savedToGallery: shot.savedToGallery,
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

    final headerStatus = SmileStatusResolver.headerStatus(
      isCameraReady: state.isCameraReady,
      tick: state.tick,
      autoSmileEnabled: state.autoSmileEnabled,
      errorMessage: state.errorMessage,
    );

    final guidanceStatus = SmileStatusResolver.guidanceStatus(
      isCameraReady: state.isCameraReady,
      tick: state.tick,
      autoSmileEnabled: state.autoSmileEnabled,
      errorMessage: state.errorMessage,
    );

    return Scaffold(
      backgroundColor: tokens.background,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.inset,
            vertical: AppSpacing.sm + 4,
          ),
          child: Column(
            children: [
              // 1. Top Header Bar (`Smile Capture` + Status Pill)
              SmileAppHeader(
                statusLabel: headerStatus.label,
                statusTone: headerStatus.tone,
              ),
              const SizedBox(height: AppSpacing.md12),

              // 2. Framed Camera Preview Viewport (~350 x 440 proportions)
              Expanded(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(AppRadius.lg),
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: tokens.panel,
                      borderRadius: BorderRadius.circular(AppRadius.lg),
                    ),
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        if (state.isCameraReady &&
                            cameraController != null &&
                            cameraController.value.isInitialized)
                          _CameraViewport(controller: cameraController)
                        else if (state.errorMessage != null)
                          Center(
                            child: Padding(
                              padding: const EdgeInsets.all(AppSpacing.lg),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    Icons.videocam_off_rounded,
                                    size: 40,
                                    color: tokens.danger,
                                  ),
                                  const SizedBox(height: AppSpacing.sm),
                                  Text(
                                    state.errorMessage!,
                                    textAlign: TextAlign.center,
                                    style: AppTypography.body.copyWith(
                                      color: tokens.textMuted,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          )
                        else
                          Center(
                            child: CircularProgressIndicator(
                              color: tokens.brand,
                            ),
                          ),

                        // Center 190x190 face guide ring with circular loading sweep
                        SmileRing(
                          phase: state.tick.phase,
                          progress: state.tick.progress,
                          faceBox: state.tick.faceBox,
                        ),

                        // Top centered status pill inside preview
                        Positioned(
                          top: AppSpacing.md,
                          left: AppSpacing.md,
                          right: AppSpacing.md,
                          child: Center(
                            child: ViewportStatusPill(
                              isCameraReady: state.isCameraReady,
                              tick: state.tick,
                              autoSmileEnabled: state.autoSmileEnabled,
                              requiredFrames: AppConfig
                                  .activeDetectionConfig.requiredSmileFrames,
                              errorMessage: state.errorMessage,
                            ),
                          ),
                        ),

                        // Bottom centered lighting & centering guidance pill
                        Positioned(
                          bottom: AppSpacing.md,
                          left: AppSpacing.md,
                          right: AppSpacing.md,
                          child: Center(
                            child: GuidancePill(
                              label: guidanceStatus.label,
                              tone: guidanceStatus.tone,
                            ),
                          ),
                        ),

                        // Brief capture shutter flash
                        FlashOverlay(visible: state.flashVisible),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.md12),

              // 3. Auto-Smile Toggle (left) + Centered 58x58 Shutter Button
              SizedBox(
                width: double.infinity,
                child: Stack(
                  alignment: Alignment.center,
                  children: [
                    Align(
                      alignment: Alignment.centerLeft,
                      child: AutoSmileToggle(
                        enabled: state.autoSmileEnabled,
                        onChanged: controller.toggleAutoSmile,
                      ),
                    ),
                    ShutterButton(
                      isBusy: state.isCapturing,
                      onPressed:
                          state.isCameraReady ? controller.captureManual : null,
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.md12),

              // 4. Capture Actions Card (`Retake`, `Gallery`, `Flip Camera`)
              ActionBarCard(
                children: [
                  AppButton(
                    label: 'Retake',
                    icon: Icons.refresh_rounded,
                    isPrimary: false,
                    compact: true,
                    onPressed: controller.retake,
                  ),
                  AppButton(
                    label: 'Gallery',
                    icon: Icons.photo_library_outlined,
                    isPrimary: false,
                    compact: true,
                    onPressed: controller.openGallery,
                  ),
                  AppButton(
                    label: 'Flip Camera',
                    isPrimary: true,
                    compact: true,
                    onPressed:
                        state.canFlipCamera ? controller.flipCamera : null,
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md12),

              // 5. Recent Captures Thumbnail Strip (`Shot 1..N` + `Undo`)
              RecentCapturesStrip(
                shots: state.recentCaptures,
                selectedIndex: state.selectedShotIndex,
                onSelectShot: (index) {
                  controller.selectShot(index);
                  final shot = state.recentCaptures[index];
                  _openShotPreview(context, ref, shot);
                },
                onUndo: state.recentCaptures.isNotEmpty
                    ? controller.undoLastCapture
                    : null,
              ),
            ],
          ),
        ),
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
