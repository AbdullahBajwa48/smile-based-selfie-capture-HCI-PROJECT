import 'package:material_ui/material_ui.dart';

/// Core design tokens aligned with the Smile Capture Figma handoff.
abstract final class AppColors {
  static const background = Color(0xFF0B1013);
  static const panel = Color(0xFF151B1F);
  static const surface = Color(0xFF252D32);
  static const surfaceElevated = Color(0xFF303A40);

  static const brand = Color(0xFF10B98A);
  static const brandDeep = Color(0xFF087E68);
  static const brandSoft = Color(0xFF183F38);
  static const inkOnBrand = Color(0xFF071410);

  static const textPrimary = Color(0xFFF5F8F7);
  static const textMuted = Color(0xFFAAB5B8);

  static const warning = Color(0xFFF59E0B);
  static const warningSoft = Color(0xFF3A2A0A);

  static const danger = Color(0xFFF87171);
  static const dangerSoft = Color(0xFF3C1618);

  static const borderSubtle = Color(0x24AAB5B8);
  static const overlayScrim = Color(0x990B1013);
}

abstract final class AppSpacing {
  static const xs = 4.0;
  static const sm = 8.0;
  static const md = 16.0;
  static const lg = 24.0;
  static const xl = 32.0;
}

abstract final class AppRadius {
  static const sm = 8.0;
  static const md = 14.0;
  static const lg = 22.0;
  static const pill = 999.0;
}
