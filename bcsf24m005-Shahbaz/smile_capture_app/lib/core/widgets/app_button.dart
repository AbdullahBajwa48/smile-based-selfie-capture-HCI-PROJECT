import 'package:material_ui/material_ui.dart';

import '../theme/app_theme.dart';
import '../tokens/app_tokens.dart';

/// Reusable action button built from Figma tokens (`14px` radius, `44px+` target).
class AppButton extends StatelessWidget {
  const AppButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.isPrimary = true,
    this.compact = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final bool isPrimary;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final bg = isPrimary ? tokens.brand : tokens.surface;
    final fg = isPrimary ? tokens.inkOnBrand : tokens.textPrimary;

    return ElevatedButton(
      onPressed: onPressed,
      style: ElevatedButton.styleFrom(
        backgroundColor: bg,
        foregroundColor: fg,
        disabledBackgroundColor:
            isPrimary ? tokens.brandSoft : tokens.surface.withValues(alpha: 0.6),
        disabledForegroundColor: tokens.textMuted,
        minimumSize: const Size(0, AppSizing.minTouchTarget),
        padding: EdgeInsets.symmetric(
          horizontal: compact ? AppSpacing.md12 : AppSpacing.md + 2,
          vertical: AppSpacing.md12 + 1,
        ),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
          side: isPrimary
              ? BorderSide.none
              : BorderSide(
                  color: tokens.borderSubtle,
                  width: AppSizing.borderThin,
                ),
        ),
        elevation: 0,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 17),
            const SizedBox(width: 7),
          ],
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: AppTypography.buttonLabel.copyWith(color: fg),
            ),
          ),
        ],
      ),
    );
  }
}

/// Bordered action container matching Figma's `Capture actions` horizontal card
/// (`radius: 16px`, `1px` border, `10x12` padding, `14px` item gap).
class ActionBarCard extends StatelessWidget {
  const ActionBarCard({
    super.key,
    required this.children,
  });

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;

    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md12,
        vertical: AppSpacing.sm + 2,
      ),
      decoration: BoxDecoration(
        color: tokens.surface,
        borderRadius: BorderRadius.circular(AppRadius.container),
        border: Border.all(
          color: tokens.borderContainer,
          width: AppSizing.borderThin,
        ),
      ),
      child: Row(
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) const SizedBox(width: AppSpacing.md12 + 2),
            Expanded(child: children[i]),
          ],
        ],
      ),
    );
  }
}

/// Auto-Smile switch with caption matching Figma's `76x45` vertical toggle.
class AutoSmileToggle extends StatelessWidget {
  const AutoSmileToggle({
    super.key,
    required this.enabled,
    required this.onChanged,
  });

  final bool enabled;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final label = enabled ? 'Auto-Smile ON' : 'Auto-Smile OFF';

    return Semantics(
      toggled: enabled,
      label: label,
      child: ConstrainedBox(
        constraints: const BoxConstraints(
          minHeight: AppSizing.minTouchTarget,
        ),
        child: InkWell(
          onTap: () => onChanged(!enabled),
          borderRadius: BorderRadius.circular(AppRadius.sm),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                AnimatedContainer(
                  duration: const Duration(milliseconds: 160),
                  width: 48,
                  height: 28,
                  padding: const EdgeInsets.all(3),
                  decoration: BoxDecoration(
                    color: enabled ? tokens.brand : tokens.surfaceElevated,
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                    border: Border.all(
                      color: enabled ? tokens.brand : tokens.borderSubtle,
                      width: AppSizing.borderThin,
                    ),
                  ),
                  child: AnimatedAlign(
                    duration: const Duration(milliseconds: 160),
                    curve: Curves.easeOutCubic,
                    alignment:
                        enabled ? Alignment.centerRight : Alignment.centerLeft,
                    child: Container(
                      width: 20,
                      height: 20,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: tokens.textPrimary,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 7),
                Text(
                  label,
                  style: AppTypography.caption.copyWith(
                    color: enabled ? tokens.brand : tokens.textMuted,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Figma mobile shutter button (`58x58` white fill, `4px` emerald border).
class ShutterButton extends StatelessWidget {
  const ShutterButton({
    super.key,
    required this.onPressed,
    this.isBusy = false,
  });

  final VoidCallback? onPressed;
  final bool isBusy;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;

    return Semantics(
      button: true,
      label: 'Manual Capture',
      child: GestureDetector(
        onTap: isBusy ? null : onPressed,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 120),
          width: AppSizing.shutterSize,
          height: AppSizing.shutterSize,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: isBusy ? tokens.brandDeep : tokens.textPrimary,
            border: Border.all(
              color: tokens.brand,
              width: AppSizing.shutterStroke,
            ),
          ),
          child: isBusy
              ? Padding(
                  padding: const EdgeInsets.all(14),
                  child: CircularProgressIndicator(
                    strokeWidth: 2.5,
                    color: tokens.textPrimary,
                  ),
                )
              : null,
        ),
      ),
    );
  }
}
