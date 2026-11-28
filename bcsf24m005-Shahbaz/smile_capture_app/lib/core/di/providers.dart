import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/capture/data/camera_service.dart';
import '../../features/capture/data/gallery_service.dart';
import '../../features/capture/data/haar_smile_detector.dart';
import '../../features/capture/data/mock_smile_detector.dart';
import '../../features/capture/data/share_service.dart';
import '../../features/capture/domain/smile_detector.dart';
import '../../features/capture/domain/smile_trigger.dart';
import '../detection_config.dart';

/// Selectable detector backend via `--dart-define=DETECTOR=haar|mock`.
enum DetectorKind { haar, mock }

abstract final class AppConfig {
  static const detectorFlag = String.fromEnvironment(
    'DETECTOR',
    defaultValue: 'haar',
  );

  static DetectorKind get detectorKind => DetectorKind.values.firstWhere(
        (kind) => kind.name == detectorFlag,
        orElse: () => DetectorKind.haar,
      );
}

final cameraServiceProvider = Provider<CameraService>((ref) {
  final service = CameraService();
  ref.onDispose(service.dispose);
  return service;
});

final galleryServiceProvider = Provider<GalleryService>((ref) {
  return GalleryService();
});

final shareServiceProvider = Provider<ShareService>((ref) {
  return ShareService();
});

final smileDetectorProvider = Provider.autoDispose<SmileDetector>((ref) {
  final SmileDetector detector = switch (AppConfig.detectorKind) {
    DetectorKind.mock => MockSmileDetector(),
    DetectorKind.haar => HaarSmileDetector(config: DetectionConfig.current),
  };
  ref.onDispose(detector.dispose);
  return detector;
});

final smileTriggerProvider = Provider.autoDispose<SmileTrigger>((ref) {
  final config = DetectionConfig.current;
  return SmileTrigger(
    requiredFrames: config.requiredSmileFrames,
    frameDecayStep: config.frameDecayStep,
    cooldown: Duration(
      milliseconds: (config.cooldownSeconds * 1000).round(),
    ),
  );
});
