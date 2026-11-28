import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/di/providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/tokens/app_tokens.dart';
import '../../../core/widgets/app_button.dart';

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
        _error = 'Camera access is needed to detect your smile offline.\n($e)';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.lg),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Container(
                padding: const EdgeInsets.all(AppSpacing.lg),
                decoration: BoxDecoration(
                  color: tokens.panel,
                  borderRadius: BorderRadius.circular(AppRadius.lg),
                  border: Border.all(color: tokens.borderSubtle),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 68,
                      height: 68,
                      decoration: BoxDecoration(
                        color: tokens.brandSoft,
                        shape: BoxShape.circle,
                        border: Border.all(color: tokens.brand, width: 1.5),
                      ),
                      child: Icon(
                        Icons.camera_front_rounded,
                        size: 32,
                        color: tokens.brand,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    Text(
                      'Smile Capture',
                      style: Theme.of(context).textTheme.headlineSmall,
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      'Everything runs 100% offline on your phone. '
                      'Allow camera access to start hands-free smile selfies.',
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                            color: tokens.textMuted,
                          ),
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    if (_loading) ...[
                      CircularProgressIndicator(color: tokens.brand),
                      const SizedBox(height: AppSpacing.md),
                      Text(
                        'Opening front camera...',
                        style: Theme.of(context).textTheme.labelMedium,
                      ),
                    ] else ...[
                      if (_error != null) ...[
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(AppSpacing.md),
                          margin: const EdgeInsets.only(bottom: AppSpacing.md),
                          decoration: BoxDecoration(
                            color: tokens.dangerSoft,
                            borderRadius: BorderRadius.circular(AppRadius.md),
                            border: Border.all(
                              color: tokens.danger.withValues(alpha: 0.5),
                            ),
                          ),
                          child: Text(
                            _error!,
                            style: Theme.of(context)
                                .textTheme
                                .bodyMedium
                                ?.copyWith(color: tokens.danger),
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
      ),
    );
  }
}
