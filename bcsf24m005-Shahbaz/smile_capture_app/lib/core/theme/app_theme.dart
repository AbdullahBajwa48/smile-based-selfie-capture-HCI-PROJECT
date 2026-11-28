import 'package:material_ui/material_ui.dart';

import '../tokens/app_tokens.dart';

/// ThemeExtension exposing semantic Smile Capture design tokens.
@immutable
class SmileTokens extends ThemeExtension<SmileTokens> {
  const SmileTokens({
    required this.background,
    required this.panel,
    required this.surface,
    required this.surfaceElevated,
    required this.brand,
    required this.brandDeep,
    required this.brandSoft,
    required this.inkOnBrand,
    required this.textPrimary,
    required this.textMuted,
    required this.warning,
    required this.warningSoft,
    required this.danger,
    required this.dangerSoft,
    required this.borderSubtle,
    required this.overlayScrim,
  });

  final Color background;
  final Color panel;
  final Color surface;
  final Color surfaceElevated;
  final Color brand;
  final Color brandDeep;
  final Color brandSoft;
  final Color inkOnBrand;
  final Color textPrimary;
  final Color textMuted;
  final Color warning;
  final Color warningSoft;
  final Color danger;
  final Color dangerSoft;
  final Color borderSubtle;
  final Color overlayScrim;

  static const dark = SmileTokens(
    background: AppColors.background,
    panel: AppColors.panel,
    surface: AppColors.surface,
    surfaceElevated: AppColors.surfaceElevated,
    brand: AppColors.brand,
    brandDeep: AppColors.brandDeep,
    brandSoft: AppColors.brandSoft,
    inkOnBrand: AppColors.inkOnBrand,
    textPrimary: AppColors.textPrimary,
    textMuted: AppColors.textMuted,
    warning: AppColors.warning,
    warningSoft: AppColors.warningSoft,
    danger: AppColors.danger,
    dangerSoft: AppColors.dangerSoft,
    borderSubtle: AppColors.borderSubtle,
    overlayScrim: AppColors.overlayScrim,
  );

  @override
  SmileTokens copyWith({
    Color? background,
    Color? panel,
    Color? surface,
    Color? surfaceElevated,
    Color? brand,
    Color? brandDeep,
    Color? brandSoft,
    Color? inkOnBrand,
    Color? textPrimary,
    Color? textMuted,
    Color? warning,
    Color? warningSoft,
    Color? danger,
    Color? dangerSoft,
    Color? borderSubtle,
    Color? overlayScrim,
  }) {
    return SmileTokens(
      background: background ?? this.background,
      panel: panel ?? this.panel,
      surface: surface ?? this.surface,
      surfaceElevated: surfaceElevated ?? this.surfaceElevated,
      brand: brand ?? this.brand,
      brandDeep: brandDeep ?? this.brandDeep,
      brandSoft: brandSoft ?? this.brandSoft,
      inkOnBrand: inkOnBrand ?? this.inkOnBrand,
      textPrimary: textPrimary ?? this.textPrimary,
      textMuted: textMuted ?? this.textMuted,
      warning: warning ?? this.warning,
      warningSoft: warningSoft ?? this.warningSoft,
      danger: danger ?? this.danger,
      dangerSoft: dangerSoft ?? this.dangerSoft,
      borderSubtle: borderSubtle ?? this.borderSubtle,
      overlayScrim: overlayScrim ?? this.overlayScrim,
    );
  }

  @override
  SmileTokens lerp(ThemeExtension<SmileTokens>? other, double t) {
    if (other is! SmileTokens) return this;
    return SmileTokens(
      background: Color.lerp(background, other.background, t)!,
      panel: Color.lerp(panel, other.panel, t)!,
      surface: Color.lerp(surface, other.surface, t)!,
      surfaceElevated: Color.lerp(surfaceElevated, other.surfaceElevated, t)!,
      brand: Color.lerp(brand, other.brand, t)!,
      brandDeep: Color.lerp(brandDeep, other.brandDeep, t)!,
      brandSoft: Color.lerp(brandSoft, other.brandSoft, t)!,
      inkOnBrand: Color.lerp(inkOnBrand, other.inkOnBrand, t)!,
      textPrimary: Color.lerp(textPrimary, other.textPrimary, t)!,
      textMuted: Color.lerp(textMuted, other.textMuted, t)!,
      warning: Color.lerp(warning, other.warning, t)!,
      warningSoft: Color.lerp(warningSoft, other.warningSoft, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      dangerSoft: Color.lerp(dangerSoft, other.dangerSoft, t)!,
      borderSubtle: Color.lerp(borderSubtle, other.borderSubtle, t)!,
      overlayScrim: Color.lerp(overlayScrim, other.overlayScrim, t)!,
    );
  }
}

extension SmileThemeContext on BuildContext {
  SmileTokens get tokens =>
      Theme.of(this).extension<SmileTokens>() ?? SmileTokens.dark;
}

abstract final class AppTheme {
  static ThemeData dark() {
    const t = SmileTokens.dark;
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: t.background,
      colorScheme: ColorScheme.dark(
        primary: t.brand,
        onPrimary: t.inkOnBrand,
        surface: t.panel,
        onSurface: t.textPrimary,
        error: t.danger,
      ),
      textTheme: TextTheme(
        headlineSmall: TextStyle(
          color: t.textPrimary,
          fontSize: 21,
          fontWeight: FontWeight.w600,
          letterSpacing: -0.2,
        ),
        titleMedium: TextStyle(
          color: t.textPrimary,
          fontSize: 16,
          fontWeight: FontWeight.w600,
        ),
        bodyMedium: TextStyle(
          color: t.textPrimary,
          fontSize: 14,
          fontWeight: FontWeight.w400,
        ),
        labelMedium: TextStyle(
          color: t.textMuted,
          fontSize: 12,
          fontWeight: FontWeight.w500,
        ),
      ),
      extensions: const [SmileTokens.dark],
    );
  }
}
