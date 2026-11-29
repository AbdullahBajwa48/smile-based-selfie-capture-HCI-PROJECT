import 'dart:io';

import 'package:material_ui/material_ui.dart';

import '../theme/app_theme.dart';
import '../tokens/app_tokens.dart';

/// Immutable record of a selfie captured during the current session.
@immutable
class CapturedShot {
  const CapturedShot({
    required this.path,
    required this.label,
    this.savedToGallery = false,
  });

  final String path;
  final String label;
  final bool savedToGallery;
}

/// Figma `Recent captures` thumbnail strip (`14px` radius, `1px` border,
/// `54x62` tiles with `Shot N` caption and right-aligned `Undo` action).
class RecentCapturesStrip extends StatelessWidget {
  const RecentCapturesStrip({
    super.key,
    required this.shots,
    required this.selectedIndex,
    required this.onSelectShot,
    required this.onUndo,
  });

  final List<CapturedShot> shots;
  final int? selectedIndex;
  final ValueChanged<int> onSelectShot;
  final VoidCallback? onUndo;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;

    return Container(
      constraints: const BoxConstraints(minHeight: AppSizing.recentStripHeight),
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm + 2,
        vertical: AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: tokens.stripBackground,
        borderRadius: BorderRadius.circular(AppRadius.md),
        border: Border.all(
          color: tokens.borderSubtle,
          width: AppSizing.borderThin,
        ),
      ),
      child: Row(
        children: [
          Expanded(
            child: shots.isEmpty
                ? Align(
                    alignment: Alignment.centerLeft,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: AppSpacing.sm,
                      ),
                      child: Text(
                        'Recent captures appear here',
                        style: AppTypography.label.copyWith(
                          color: tokens.textMuted,
                        ),
                      ),
                    ),
                  )
                : SizedBox(
                    height: AppSizing.thumbHeight,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      itemCount: shots.length,
                      separatorBuilder: (_, __) => const SizedBox(width: 7),
                      itemBuilder: (context, index) {
                        final shot = shots[index];
                        final isSelected = selectedIndex == index;
                        return _ShotThumbnailTile(
                          shot: shot,
                          isSelected: isSelected,
                          onTap: () => onSelectShot(index),
                        );
                      },
                    ),
                  ),
          ),
          const SizedBox(width: 7),
          _UndoActionButton(
            enabled: shots.isNotEmpty && onUndo != null,
            onPressed: onUndo,
          ),
        ],
      ),
    );
  }
}

class _ShotThumbnailTile extends StatelessWidget {
  const _ShotThumbnailTile({
    required this.shot,
    required this.isSelected,
    required this.onTap,
  });

  final CapturedShot shot;
  final bool isSelected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final file = File(shot.path);

    return Semantics(
      button: true,
      selected: isSelected,
      label: '${shot.label} preview',
      child: GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 140),
          width: AppSizing.thumbWidth,
          height: AppSizing.thumbHeight,
          padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
          decoration: BoxDecoration(
            color: isSelected ? tokens.brandSoft : tokens.thumbnailInactive,
            borderRadius: BorderRadius.circular(AppRadius.tile),
            border: isSelected
                ? Border.all(
                    color: tokens.brand,
                    width: AppSizing.borderActive,
                  )
                : null,
          ),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Container(
                width: 30,
                height: 30,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: tokens.textPrimary.withValues(alpha: 0.85),
                ),
                clipBehavior: Clip.antiAlias,
                child: file.existsSync()
                    ? Image.file(
                        file,
                        fit: BoxFit.cover,
                        errorBuilder: (_, __, ___) => Icon(
                          Icons.person_rounded,
                          size: 18,
                          color: tokens.surface,
                        ),
                      )
                    : Icon(
                        Icons.person_rounded,
                        size: 18,
                        color: tokens.surface,
                      ),
              ),
              Text(
                shot.label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AppTypography.caption.copyWith(
                  color: tokens.textPrimary,
                  fontSize: 10,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _UndoActionButton extends StatelessWidget {
  const _UndoActionButton({
    required this.enabled,
    required this.onPressed,
  });

  final bool enabled;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final fg = enabled
        ? tokens.textPrimary
        : tokens.textMuted.withValues(alpha: 0.45);

    return Semantics(
      button: true,
      enabled: enabled,
      label: 'Undo last capture',
      child: InkWell(
        onTap: enabled ? onPressed : null,
        borderRadius: BorderRadius.circular(AppRadius.tile),
        child: SizedBox(
          width: AppSizing.minTouchTarget + 4,
          height: AppSizing.thumbHeight,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(Icons.undo_rounded, size: 20, color: fg),
              const SizedBox(height: 4),
              Text(
                'Undo',
                style: AppTypography.caption.copyWith(color: fg),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
