import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/di/providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/tokens/app_tokens.dart';
import '../../../core/widgets/app_button.dart';

/// Instant post-capture preview offering Retake and Share actions.
class PreviewPage extends ConsumerStatefulWidget {
  const PreviewPage({
    super.key,
    required this.imagePath,
    required this.savedToGallery,
  });

  final String imagePath;
  final bool savedToGallery;

  @override
  ConsumerState<PreviewPage> createState() => _PreviewPageState();
}

class _PreviewPageState extends ConsumerState<PreviewPage> {
  String? _shareError;

  Future<void> _handleShare() async {
    setState(() => _shareError = null);
    try {
      await ref.read(shareServiceProvider).shareImage(widget.imagePath);
    } catch (e) {
      if (!mounted) return;
      setState(() => _shareError = 'Could not open share sheet: $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;

    return Scaffold(
      backgroundColor: tokens.background,
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.md,
                vertical: AppSpacing.sm + 4,
              ),
              child: Row(
                children: [
                  IconButton(
                    onPressed: () => context.pop(),
                    icon: Icon(Icons.arrow_back_rounded, color: tokens.textPrimary),
                    tooltip: 'Retake',
                  ),
                  const SizedBox(width: AppSpacing.xs),
                  Expanded(
                    child: Text(
                      'Selfie Preview',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpacing.sm + 4,
                      vertical: AppSpacing.xs + 2,
                    ),
                    decoration: BoxDecoration(
                      color: widget.savedToGallery
                          ? tokens.brandSoft
                          : tokens.warningSoft,
                      borderRadius: BorderRadius.circular(AppRadius.pill),
                      border: Border.all(
                        color: widget.savedToGallery
                            ? tokens.brand
                            : tokens.warning,
                      ),
                    ),
                    child: Text(
                      widget.savedToGallery ? 'Saved to Gallery' : 'Local Only',
                      style: Theme.of(context).textTheme.labelMedium?.copyWith(
                            color: widget.savedToGallery
                                ? tokens.brand
                                : tokens.warning,
                          ),
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(AppRadius.lg),
                  child: Image.file(
                    File(widget.imagePath),
                    fit: BoxFit.contain,
                  ),
                ),
              ),
            ),
            if (_shareError != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.md,
                  AppSpacing.sm,
                  AppSpacing.md,
                  0,
                ),
                child: Text(
                  _shareError!,
                  style: Theme.of(context)
                      .textTheme
                      .labelMedium
                      ?.copyWith(color: tokens.danger),
                ),
              ),
            Padding(
              padding: const EdgeInsets.all(AppSpacing.lg),
              child: Row(
                children: [
                  Expanded(
                    child: AppButton(
                      label: 'Retake',
                      icon: Icons.refresh_rounded,
                      isPrimary: false,
                      onPressed: () => context.pop(),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: AppButton(
                      label: 'Share',
                      icon: Icons.share_rounded,
                      onPressed: _handleShare,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
