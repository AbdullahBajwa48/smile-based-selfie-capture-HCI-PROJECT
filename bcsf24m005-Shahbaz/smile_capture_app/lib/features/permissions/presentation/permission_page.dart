import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/di/providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/tokens/app_tokens.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_header.dart';
import '../../../core/widgets/status_banner.dart';

/// Requests offline camera permission and initializes the front camera
/// before routing to the live capture screen.
class PermissionPage extends ConsumerStatefulWidget {
  const PermissionPage({super.key});

  @override
  ConsumerState<PermissionPage> createState() => _PermissionPageState();
}

class _PermissionPageState extends ConsumerState<PermissionPage> {
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    Future.microtask(_requestAndOpenCamera);
  }

  Future<void> _requestAndOpenCamera() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final cameraService = ref.read(cameraServiceProvider);
      if (!cameraService.isInitialized) {
        await cameraService.initialize();
      }
      if (!mounted) return;
      context.go('/capture');
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Camera permission denied or device unavailable.\n($e)';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;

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
              SmileAppHeader(
                statusLabel: _error != null ? 'Camera error' : 'Initializing',
                statusTone:
                    _error != null ? StatusPillTone.error : StatusPillTone.idle,
              ),
              Expanded(
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 420),
                    child: Container(
                      padding: const EdgeInsets.all(AppSpacing.lg),
                      decoration: BoxDecoration(
                        color: tokens.panel,
                        borderRadius: BorderRadius.circular(AppRadius.lg),
                        border: Border.all(
                          color: tokens.borderContainer.withValues(alpha: 0.45),
                        ),
                      ),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            width: 84,
                            height: 84,
                            decoration: BoxDecoration(
                              color: tokens.ringFill,
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: tokens.brand,
                                width: AppSizing.shutterStroke,
                              ),
                            ),
                            child: Icon(
                              Icons.camera_front_rounded,
                              size: 36,
                              color: tokens.brand,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.lg),
                          Text(
                            'Hands-Free Smile Selfies',
                            style: AppTypography.screenTitle,
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          Text(
                            'Everything runs 100% offline on your phone. '
                            'Allow camera access to start smile detection.',
                            style: AppTypography.body.copyWith(
                              color: tokens.textMuted,
                            ),
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: AppSpacing.lg),
                          if (_loading) ...[
                            CircularProgressIndicator(color: tokens.brand),
                            const SizedBox(height: AppSpacing.md),
                            const GuidancePill(
                              label: 'Opening front camera...',
                              tone: StatusPillTone.idle,
                            ),
                          ] else ...[
                            if (_error != null) ...[
                              Container(
                                width: double.infinity,
                                padding: const EdgeInsets.all(AppSpacing.md),
                                margin: const EdgeInsets.only(
                                  bottom: AppSpacing.md,
                                ),
                                decoration: BoxDecoration(
                                  color: tokens.dangerSoft,
                                  borderRadius: BorderRadius.circular(
                                    AppRadius.md,
                                  ),
                                  border: Border.all(
                                    color: tokens.danger.withValues(alpha: 0.5),
                                  ),
                                ),
                                child: Text(
                                  _error!,
                                  style: AppTypography.body.copyWith(
                                    color: tokens.textPrimary,
                                  ),
                                  textAlign: TextAlign.center,
                                ),
                              ),
                            ],
                            SizedBox(
                              width: double.infinity,
                              child: AppButton(
                                label: 'Allow Camera Access',
                                icon: Icons.videocam_rounded,
                                onPressed: _requestAndOpenCamera,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
