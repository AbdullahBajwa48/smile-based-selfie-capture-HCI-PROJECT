import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/di/providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/tokens/app_tokens.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_header.dart';
import '../../../core/widgets/status_banner.dart';

/// Selfie preview screen styled with the global Figma design tokens and
/// reusable components, offering Retake, Gallery, and Share actions.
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
  String? _error;

  Future<void> _handleShare() async {
    setState(() => _error = null);
    try {
      await ref.read(shareServiceProvider).shareImage(widget.imagePath);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = 'Could not open share sheet: $e');
    }
  }

  Future<void> _handleOpenGallery() async {
    setState(() => _error = null);
    try {
      await ref.read(galleryServiceProvider).openGallery();
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = 'Could not open gallery: $e');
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
                title: 'Selfie Preview',
                statusLabel:
                    widget.savedToGallery ? 'Saved' : 'Local Preview',
                statusTone: widget.savedToGallery
                    ? StatusPillTone.captured
                    : StatusPillTone.warning,
                leading: InkWell(
                  onTap: () => context.pop(),
                  borderRadius: BorderRadius.circular(AppRadius.pill),
                  child: Container(
                    width: AppSizing.minTouchTarget,
                    height: AppSizing.minTouchTarget,
                    decoration: BoxDecoration(
                      color: tokens.surface,
                      shape: BoxShape.circle,
                      border: Border.all(
                        color: tokens.borderSubtle,
                        width: AppSizing.borderThin,
                      ),
                    ),
                    child: Icon(
                      Icons.arrow_back_rounded,
                      color: tokens.textPrimary,
                      size: 20,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              Expanded(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(AppRadius.lg),
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: tokens.panel,
                      borderRadius: BorderRadius.circular(AppRadius.lg),
                      border: Border.all(
                        color: tokens.borderContainer.withValues(alpha: 0.4),
                      ),
                    ),
                    child: Center(
                      child: Image.file(
                        File(widget.imagePath),
                        fit: BoxFit.contain,
                      ),
                    ),
                  ),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: AppSpacing.sm),
                StatusPill(
                  label: _error!,
                  tone: StatusPillTone.error,
                  compact: true,
                ),
              ],
              const SizedBox(height: AppSpacing.md),
              ActionBarCard(
                children: [
                  AppButton(
                    label: 'Retake',
                    icon: Icons.refresh_rounded,
                    isPrimary: false,
                    compact: true,
                    onPressed: () => context.pop(),
                  ),
                  AppButton(
                    label: 'Gallery',
                    icon: Icons.photo_library_outlined,
                    isPrimary: false,
                    compact: true,
                    onPressed: _handleOpenGallery,
                  ),
                  AppButton(
                    label: 'Share',
                    icon: Icons.share_rounded,
                    isPrimary: true,
                    compact: true,
                    onPressed: _handleShare,
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
