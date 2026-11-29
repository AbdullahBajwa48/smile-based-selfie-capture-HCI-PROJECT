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
    required this.stripBackground,
    required this.thumbnailInactive,
    required this.guidanceBackground,
    required this.overlayPill,
    required this.brand,
    required this.brandDeep,
    required this.brandSoft,
    required this.ringFill,
    required this.inkOnBrand,
    required this.textPrimary,
    required this.textMuted,
    required this.warning,
    required this.warningSoft,
    required this.danger,
    required this.dangerSoft,
    required this.borderSubtle,
    required this.borderContainer,
    required this.overlayScrim,
  });

  final Color background;
  final Color panel;
  final Color surface;
  final Color surfaceElevated;
  final Color stripBackground;
  final Color thumbnailInactive;
  final Color guidanceBackground;
  final Color overlayPill;
  final Color brand;
  final Color brandDeep;
  final Color brandSoft;
  final Color ringFill;
  final Color inkOnBrand;
  final Color textPrimary;
  final Color textMuted;
  final Color warning;
  final Color warningSoft;
  final Color danger;
  final Color dangerSoft;
  final Color borderSubtle;
  final Color borderContainer;
  final Color overlayScrim;

  static const dark = SmileTokens(
    background: AppColors.background,
    panel: AppColors.panel,
    surface: AppColors.surface,
    surfaceElevated: AppColors.surfaceElevated,
    stripBackground: AppColors.stripBackground,
    thumbnailInactive: AppColors.thumbnailInactive,
    guidanceBackground: AppColors.guidanceBackground,
    overlayPill: AppColors.overlayPill,
    brand: AppColors.brand,
    brandDeep: AppColors.brandDeep,
    brandSoft: AppColors.brandSoft,
    ringFill: AppColors.ringFill,
    inkOnBrand: AppColors.inkOnBrand,
    textPrimary: AppColors.textPrimary,
    textMuted: AppColors.textMuted,
    warning: AppColors.warning,
    warningSoft: AppColors.warningSoft,
    danger: AppColors.danger,
    dangerSoft: AppColors.dangerSoft,
    borderSubtle: AppColors.borderSubtle,
    borderContainer: AppColors.borderContainer,
    overlayScrim: AppColors.overlayScrim,
  );

  @override
  SmileTokens copyWith({
    Color? background,
    Color? panel,
    Color? surface,
    Color? surfaceElevated,
    Color? stripBackground,
    Color? thumbnailInactive,
    Color? guidanceBackground,
    Color? overlayPill,
    Color? brand,
    Color? brandDeep,
    Color? brandSoft,
    Color? ringFill,
    Color? inkOnBrand,
    Color? textPrimary,
    Color? textMuted,
    Color? warning,
    Color? warningSoft,
    Color? danger,
    Color? dangerSoft,
    Color? borderSubtle,
    Color? borderContainer,
    Color? overlayScrim,
  }) {
    return SmileTokens(
      background: background ?? this.background,
      panel: panel ?? this.panel,
      surface: surface ?? this.surface,
      surfaceElevated: surfaceElevated ?? this.surfaceElevated,
      stripBackground: stripBackground ?? this.stripBackground,
      thumbnailInactive: thumbnailInactive ?? this.thumbnailInactive,
      guidanceBackground: guidanceBackground ?? this.guidanceBackground,
      overlayPill: overlayPill ?? this.overlayPill,
      brand: brand ?? this.brand,
      brandDeep: brandDeep ?? this.brandDeep,
      brandSoft: brandSoft ?? this.brandSoft,
      ringFill: ringFill ?? this.ringFill,
      inkOnBrand: inkOnBrand ?? this.inkOnBrand,
      textPrimary: textPrimary ?? this.textPrimary,
      textMuted: textMuted ?? this.textMuted,
      warning: warning ?? this.warning,
      warningSoft: warningSoft ?? this.warningSoft,
      danger: danger ?? this.danger,
      dangerSoft: dangerSoft ?? this.dangerSoft,
      borderSubtle: borderSubtle ?? this.borderSubtle,
      borderContainer: borderContainer ?? this.borderContainer,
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
      stripBackground: Color.lerp(stripBackground, other.stripBackground, t)!,
      thumbnailInactive:
          Color.lerp(thumbnailInactive, other.thumbnailInactive, t)!,
      guidanceBackground:
          Color.lerp(guidanceBackground, other.guidanceBackground, t)!,
      overlayPill: Color.lerp(overlayPill, other.overlayPill, t)!,
      brand: Color.lerp(brand, other.brand, t)!,
      brandDeep: Color.lerp(brandDeep, other.brandDeep, t)!,
      brandSoft: Color.lerp(brandSoft, other.brandSoft, t)!,
      ringFill: Color.lerp(ringFill, other.ringFill, t)!,
      inkOnBrand: Color.lerp(inkOnBrand, other.inkOnBrand, t)!,
      textPrimary: Color.lerp(textPrimary, other.textPrimary, t)!,
      textMuted: Color.lerp(textMuted, other.textMuted, t)!,
      warning: Color.lerp(warning, other.warning, t)!,
      warningSoft: Color.lerp(warningSoft, other.warningSoft, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      dangerSoft: Color.lerp(dangerSoft, other.dangerSoft, t)!,
      borderSubtle: Color.lerp(borderSubtle, other.borderSubtle, t)!,
      borderContainer: Color.lerp(borderContainer, other.borderContainer, t)!,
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
      textTheme: const TextTheme(
        headlineMedium: AppTypography.h1,
        headlineSmall: AppTypography.screenTitle,
        titleMedium: TextStyle(
          color: AppColors.textPrimary,
          fontSize: 16,
          fontWeight: FontWeight.w600,
        ),
        bodyMedium: AppTypography.body,
        labelLarge: AppTypography.buttonLabel,
        labelMedium: AppTypography.label,
        labelSmall: AppTypography.caption,
      ),
      extensions: const [SmileTokens.dark],
    );
  }
}
