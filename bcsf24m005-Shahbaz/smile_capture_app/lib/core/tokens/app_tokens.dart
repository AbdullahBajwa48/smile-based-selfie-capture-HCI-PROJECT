import 'package:material_ui/material_ui.dart';

/// Core color tokens aligned verbatim with the Smile Capture Figma handoff.
abstract final class AppColors {
  static const background = Color(0xFF0B1013);
  static const panel = Color(0xFF151B1F);
  static const surface = Color(0xFF252D32);
  static const surfaceElevated = Color(0xFF303A40);

  /// Recent captures strip container background (`hsba(203, 29%, 18%, 1)`).
  static const stripBackground = Color(0xFF21292E);

  /// Inactive thumbnail tile background (`hsba(203, 21%, 34%, 1)`).
  static const thumbnailInactive = Color(0xFF445057);

  /// Guidance pill background (`hsba(164, 32%, 13%, 1)`).
  static const guidanceBackground = Color(0xFF17211E);

  /// Overlay status pill background inside the camera viewport.
  static const overlayPill = Color(0xCC252D32);

  static const brand = Color(0xFF10B98A);
  static const brandDeep = Color(0xFF087E68);
  static const brandSoft = Color(0xFF183F38);
  static const ringFill = Color(0x40183F38);
  static const inkOnBrand = Color(0xFF071410);

  static const textPrimary = Color(0xFFF5F8F7);
  static const textMuted = Color(0xFFAAB5B8);

  static const warning = Color(0xFFF59E0B);
  static const warningSoft = Color(0xFF3A2A0A);

  static const danger = Color(0xFFF87171);
  static const dangerSoft = Color(0xFF7A2628);

  /// Subtle border tokens (`hsba(200, 15%, 47%, 1)` & `hsba(201, 15%, 53%, 1)`).
  static const borderSubtle = Color(0xFF667278);
  static const borderContainer = Color(0xFF738087);
  static const overlayScrim = Color(0x990B1013);
}

/// Core spacing scale from the Figma handoff: 4 / 8 / 12 / 16 / 20 / 24 / 32 px.
abstract final class AppSpacing {
  static const xxs = 4.0;
  static const xs = 4.0;
  static const sm = 8.0;
  static const md12 = 12.0;
  static const md = 16.0;
  static const inset = 20.0;
  static const lg = 24.0;
  static const xl = 32.0;
}

/// Core border radius scale from the Figma handoff: 8 / 9 / 14 / 16 / 22 / 999 px.
abstract final class AppRadius {
  static const sm = 8.0;
  static const tile = 9.0;
  static const md = 14.0;
  static const container = 16.0;
  static const lg = 22.0;
  static const pill = 999.0;
}

/// Figma component stroke widths and fixed widget dimensions.
abstract final class AppSizing {
  static const borderThin = 1.0;
  static const borderActive = 2.0;
  static const shutterStroke = 4.0;
  static const ringStroke = 8.0;

  static const minTouchTarget = 44.0;
  static const shutterSize = 58.0;
  static const faceGuideRing = 190.0;

  static const thumbWidth = 54.0;
  static const thumbHeight = 62.0;
  static const recentStripHeight = 80.0;
  static const previewAspectRatio = 350.0 / 440.0;
}

/// Typography tokens matching the Figma mobile handoff (`Inter` hierarchy).
abstract final class AppTypography {
  static const fontFamily = 'Inter';

  static const h1 = TextStyle(
    fontSize: 32,
    fontWeight: FontWeight.w700,
    height: 1.15,
    color: AppColors.textPrimary,
  );

  static const screenTitle = TextStyle(
    fontSize: 21,
    fontWeight: FontWeight.w700,
    height: 1.0,
    letterSpacing: 0,
    color: AppColors.textPrimary,
  );

  static const body = TextStyle(
    fontSize: 14,
    fontWeight: FontWeight.w400,
    height: 1.35,
    color: AppColors.textPrimary,
  );

  static const buttonLabel = TextStyle(
    fontSize: 13,
    fontWeight: FontWeight.w600,
    height: 1.1,
    color: AppColors.textPrimary,
  );

  static const label = TextStyle(
    fontSize: 12,
    fontWeight: FontWeight.w500,
    height: 1.1,
    color: AppColors.textPrimary,
  );

  static const caption = TextStyle(
    fontSize: 11,
    fontWeight: FontWeight.w500,
    height: 1.1,
    color: AppColors.textMuted,
  );
}
