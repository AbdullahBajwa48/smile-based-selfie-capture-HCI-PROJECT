import 'package:material_ui/material_ui.dart';

import '../theme/app_theme.dart';

/// Brief shutter flash overlay triggered at the moment a selfie snaps.
class FlashOverlay extends StatelessWidget {
  const FlashOverlay({
    super.key,
    required this.visible,
  });

  final bool visible;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    return IgnorePointer(
      child: AnimatedOpacity(
        opacity: visible ? 0.85 : 0.0,
        duration: const Duration(milliseconds: 120),
        curve: Curves.easeOut,
        child: ColoredBox(
          color: tokens.textPrimary,
          child: const SizedBox.expand(),
        ),
      ),
    );
  }
}
