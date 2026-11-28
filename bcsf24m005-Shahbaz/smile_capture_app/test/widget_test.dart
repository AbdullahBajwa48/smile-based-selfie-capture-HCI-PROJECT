import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:smile_capture_app/core/theme/app_theme.dart';
import 'package:smile_capture_app/core/widgets/smile_ring.dart';
import 'package:smile_capture_app/core/widgets/status_banner.dart';
import 'package:smile_capture_app/features/capture/domain/smile_trigger.dart';
import 'package:smile_capture_app/features/capture/presentation/preview_page.dart';

void main() {
  testWidgets('StatusBanner and SmileRing render all key phases', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.dark(),
        home: const Scaffold(
          body: Stack(
            children: [
              SmileRing(phase: TriggerPhase.smiling, progress: 0.5),
              Align(
                alignment: Alignment.topCenter,
                child: StatusBanner(
                  tick: TriggerTick(
                    phase: TriggerPhase.smiling,
                    holdCount: 3,
                    progress: 0.5,
                    shouldCapture: false,
                  ),
                  autoSmileEnabled: true,
                  requiredFrames: 6,
                ),
              ),
            ],
          ),
        ),
      ),
    );

    expect(find.text('Hold your smile... (3/6)'), findsOneWidget);
  });

  testWidgets('PreviewPage renders Retake and Share controls', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.dark(),
          home: const PreviewPage(
            imagePath: 'non_existent_preview.jpg',
            savedToGallery: true,
          ),
        ),
      ),
    );

    expect(find.text('Selfie Preview'), findsOneWidget);
    expect(find.text('Saved to Gallery'), findsOneWidget);
    expect(find.text('Retake'), findsOneWidget);
    expect(find.text('Share'), findsOneWidget);
  });
}
