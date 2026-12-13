import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:smile_capture_app/core/theme/app_theme.dart';
import 'package:smile_capture_app/core/widgets/app_button.dart';
import 'package:smile_capture_app/core/widgets/app_header.dart';
import 'package:smile_capture_app/core/widgets/recent_captures_strip.dart';
import 'package:smile_capture_app/core/widgets/smile_ring.dart';
import 'package:smile_capture_app/core/widgets/status_banner.dart';
import 'package:smile_capture_app/features/capture/domain/smile_trigger.dart';
import 'package:smile_capture_app/features/capture/presentation/preview_page.dart';

void main() {
  testWidgets('Global HUD widgets match Figma labels and states', (
    tester,
  ) async {
    var autoSmile = false;
    var shutterTapped = false;
    var undoTapped = false;
    int? selectedIndex;

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.dark(),
        home: StatefulBuilder(
          builder: (context, setState) {
            return Scaffold(
              body: Column(
                children: [
                  const SmileAppHeader(
                    statusLabel: 'Camera ready',
                    statusTone: StatusPillTone.ready,
                  ),
                  const Expanded(
                    child: Stack(
                      children: [
                        SmileRing(
                          phase: TriggerPhase.smiling,
                          progress: 0.5,
                        ),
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
                        Align(
                          alignment: Alignment.bottomCenter,
                          child: GuidancePill(
                            label: 'Good lighting · Face centered',
                          ),
                        ),
                      ],
                    ),
                  ),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      AutoSmileToggle(
                        enabled: autoSmile,
                        onChanged: (value) => setState(() => autoSmile = value),
                      ),
                      ShutterButton(
                        onPressed: () => shutterTapped = true,
                      ),
                    ],
                  ),
                  ActionBarCard(
                    children: [
                      AppButton(
                        label: 'Retake',
                        isPrimary: false,
                        onPressed: () {},
                      ),
                      AppButton(
                        label: 'Gallery',
                        isPrimary: false,
                        onPressed: () {},
                      ),
                      AppButton(
                        label: 'Flip Camera',
                        onPressed: () {},
                      ),
                    ],
                  ),
                  RecentCapturesStrip(
                    shots: const [
                      CapturedShot(path: 'shot1.jpg', label: 'Shot 1'),
                      CapturedShot(path: 'shot2.jpg', label: 'Shot 2'),
                    ],
                    selectedIndex: selectedIndex ?? 0,
                    onSelectShot: (idx) => setState(() => selectedIndex = idx),
                    onUndo: () => undoTapped = true,
                  ),
                ],
              ),
            );
          },
        ),
      ),
    );

    expect(find.text('Smile Capture'), findsOneWidget);
    expect(find.text('Camera ready'), findsOneWidget);
    expect(find.text('Hold smile · 3/6'), findsOneWidget);
    expect(find.text('Good lighting · Face centered'), findsOneWidget);
    expect(find.text('Auto-Smile OFF'), findsOneWidget);
    expect(find.text('Retake'), findsOneWidget);
    expect(find.text('Gallery'), findsOneWidget);
    expect(find.text('Flip Camera'), findsOneWidget);
    expect(find.text('Shot 1'), findsOneWidget);
    expect(find.text('Shot 2'), findsOneWidget);
    expect(find.text('Undo'), findsOneWidget);

    await tester.tap(find.text('Auto-Smile OFF'));
    await tester.pump();
    expect(find.text('Auto-Smile ON'), findsOneWidget);

    await tester.tap(find.byType(ShutterButton));
    expect(shutterTapped, isTrue);

    await tester.tap(find.text('Shot 2'));
    await tester.pump();
    expect(selectedIndex, 1);

    await tester.tap(find.text('Undo'));
    expect(undoTapped, isTrue);
  });

  testWidgets('PreviewPage renders Retake, Gallery, and Share controls', (
    tester,
  ) async {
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
    expect(find.text('Saved'), findsOneWidget);
    expect(find.text('Retake'), findsOneWidget);
    expect(find.text('Gallery'), findsOneWidget);
    expect(find.text('Share'), findsOneWidget);
  });
}
