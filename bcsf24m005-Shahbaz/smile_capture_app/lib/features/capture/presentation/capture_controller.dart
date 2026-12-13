import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:vibration/vibration.dart';

import '../../../core/di/providers.dart';
import '../../../core/widgets/recent_captures_strip.dart';
import '../data/camera_service.dart';
import '../data/gallery_service.dart';
import '../domain/camera_frame.dart';
import '../domain/smile_detector.dart';
import '../domain/smile_trigger.dart';

@immutable
class CaptureState {
  const CaptureState({
    this.isCameraReady = false,
    this.isDetectorReady = false,
    this.isCapturing = false,
    this.isFrontCamera = true,
    this.canFlipCamera = false,
    this.autoSmileEnabled = true,
    this.flashVisible = false,
    this.tick = const TriggerTick(
      phase: TriggerPhase.noFace,
      holdCount: 0,
      progress: 0.0,
      shouldCapture: false,
    ),
    this.recentCaptures = const [],
    this.selectedShotIndex,
    this.capturedCount = 0,
    this.errorMessage,
  });

  final bool isCameraReady;
  final bool isDetectorReady;
  final bool isCapturing;
  final bool isFrontCamera;
  final bool canFlipCamera;
  final bool autoSmileEnabled;
  final bool flashVisible;
  final TriggerTick tick;
  final List<CapturedShot> recentCaptures;
  final int? selectedShotIndex;
  final int capturedCount;
  final String? errorMessage;

  CapturedShot? get selectedShot {
    final index = selectedShotIndex;
    if (index == null || index < 0 || index >= recentCaptures.length) {
      return null;
    }
    return recentCaptures[index];
  }

  String? get lastCapturedPath =>
      recentCaptures.isEmpty ? null : recentCaptures.last.path;

  bool get savedToGallery =>
      recentCaptures.isEmpty ? false : recentCaptures.last.savedToGallery;

  CaptureState copyWith({
    bool? isCameraReady,
    bool? isDetectorReady,
    bool? isCapturing,
    bool? isFrontCamera,
    bool? canFlipCamera,
    bool? autoSmileEnabled,
    bool? flashVisible,
    TriggerTick? tick,
    List<CapturedShot>? recentCaptures,
    int? selectedShotIndex,
    bool clearSelectedShot = false,
    int? capturedCount,
    String? errorMessage,
    bool clearError = false,
  }) {
    return CaptureState(
      isCameraReady: isCameraReady ?? this.isCameraReady,
      isDetectorReady: isDetectorReady ?? this.isDetectorReady,
      isCapturing: isCapturing ?? this.isCapturing,
      isFrontCamera: isFrontCamera ?? this.isFrontCamera,
      canFlipCamera: canFlipCamera ?? this.canFlipCamera,
      autoSmileEnabled: autoSmileEnabled ?? this.autoSmileEnabled,
      flashVisible: flashVisible ?? this.flashVisible,
      tick: tick ?? this.tick,
      recentCaptures: recentCaptures ?? this.recentCaptures,
      selectedShotIndex: clearSelectedShot
          ? null
          : (selectedShotIndex ?? this.selectedShotIndex),
      capturedCount: capturedCount ?? this.capturedCount,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

final captureControllerProvider =
    NotifierProvider.autoDispose<CaptureController, CaptureState>(
  CaptureController.new,
);

/// Coordinates the camera stream, detector inference, [SmileTrigger],
/// haptic/flash shutter feedback, recent captures strip, and gallery saving.
class CaptureController extends Notifier<CaptureState> {
  late final CameraService _cameraService;
  late final SmileDetector _detector;
  late final SmileTrigger _trigger;
  late final GalleryService _galleryService;

  bool _analyzingFrame = false;
  bool _disposed = false;
  int _nextShotNumber = 1;
  Timer? _flashTimer;
  Timer? _cooldownTimer;

  @override
  CaptureState build() {
    _cameraService = ref.watch(cameraServiceProvider);
    _detector = ref.watch(smileDetectorProvider);
    _trigger = ref.watch(smileTriggerProvider);
    _galleryService = ref.watch(galleryServiceProvider);

    ref.onDispose(() {
      _disposed = true;
      _flashTimer?.cancel();
      _cooldownTimer?.cancel();
    });

    Future.microtask(_startup);
    return const CaptureState();
  }

  Future<void> _startup() async {
    try {
      if (!_cameraService.isInitialized) {
        await _cameraService.initialize();
      }
      if (_disposed) return;

      state = state.copyWith(
        isCameraReady: true,
        isFrontCamera: _cameraService.isFrontCamera,
        canFlipCamera: _cameraService.canFlipCamera,
        clearError: true,
      );

      await _detector.init();
      if (_disposed) return;

      state = state.copyWith(isDetectorReady: true);
      await _startStream();
    } catch (e) {
      if (_disposed) return;
      state = state.copyWith(
        errorMessage: 'Camera permission or device unavailable: $e',
      );
    }
  }

  Future<void> _startStream() async {
    if (_disposed || !_cameraService.isInitialized) return;
    await _cameraService.startImageStream(_onFrame);
  }

  Future<void> resumeStream() async {
    if (_disposed) return;
    _trigger.resetHold();
    await _startStream();
  }

  void _onFrame(CameraFrame frame) {
    if (_disposed ||
        _analyzingFrame ||
        state.isCapturing ||
        !state.isCameraReady ||
        !state.isDetectorReady) {
      return;
    }

    _analyzingFrame = true;
    _processFrame(frame);
  }

  Future<void> _processFrame(CameraFrame frame) async {
    try {
      final result = await _detector.analyze(frame);
      if (_disposed || state.isCapturing) return;

      final tick = _trigger.push(
        result: result,
        autoSmileEnabled: state.autoSmileEnabled,
        now: DateTime.now(),
      );

      state = state.copyWith(tick: tick);

      if (tick.shouldCapture) {
        await _snapPhoto();
      }
    } finally {
      _analyzingFrame = false;
    }
  }

  void toggleAutoSmile([bool? value]) {
    final next = value ?? !state.autoSmileEnabled;
    _trigger.resetHold();
    state = state.copyWith(
      autoSmileEnabled: next,
      tick: TriggerTick(
        phase: next ? TriggerPhase.noFace : TriggerPhase.idle,
        holdCount: 0,
        progress: 0.0,
        shouldCapture: false,
      ),
    );
  }

  void selectShot(int index) {
    if (index < 0 || index >= state.recentCaptures.length) return;
    state = state.copyWith(selectedShotIndex: index);
  }

  /// Removes the selected (or most recent) shot and resets detector hold so
  /// the user can immediately frame a retake.
  Future<void> retake() async {
    _trigger.resetHold();
    _cooldownTimer?.cancel();

    final list = List<CapturedShot>.from(state.recentCaptures);
    int? removeIndex = state.selectedShotIndex;
    if (removeIndex != null &&
        removeIndex >= 0 &&
        removeIndex < list.length) {
      final removed = list.removeAt(removeIndex);
      _deleteTempFile(removed.path);
    }

    final int? nextIndex = list.isEmpty ? null : list.length - 1;
    state = state.copyWith(
      recentCaptures: list,
      selectedShotIndex: nextIndex,
      clearSelectedShot: nextIndex == null,
      clearError: true,
      tick: TriggerTick(
        phase: state.autoSmileEnabled ? TriggerPhase.noFace : TriggerPhase.idle,
        holdCount: 0,
        progress: 0.0,
        shouldCapture: false,
      ),
    );
    await _startStream();
  }

  /// Removes the latest captured shot from the session thumbnail strip.
  void undoLastCapture() {
    if (state.recentCaptures.isEmpty) return;
    final list = List<CapturedShot>.from(state.recentCaptures);
    final removed = list.removeLast();
    _deleteTempFile(removed.path);

    int? nextSelected = state.selectedShotIndex;
    if (list.isEmpty) {
      nextSelected = null;
    } else if (nextSelected == null || nextSelected >= list.length) {
      nextSelected = list.length - 1;
    }

    state = state.copyWith(
      recentCaptures: list,
      selectedShotIndex: nextSelected,
      clearSelectedShot: nextSelected == null,
      clearError: true,
    );
  }

  Future<void> openGallery() async {
    try {
      await _galleryService.openGallery();
    } catch (e) {
      if (_disposed) return;
      state = state.copyWith(
        errorMessage: 'Unable to open device gallery: $e',
      );
    }
  }

  Future<void> flipCamera() async {
    if (state.isCapturing || !_cameraService.canFlipCamera) return;
    try {
      _trigger.resetHold();
      state = state.copyWith(isCameraReady: false, clearError: true);
      await _cameraService.flipCamera();
      if (_disposed) return;

      state = state.copyWith(
        isCameraReady: true,
        isFrontCamera: _cameraService.isFrontCamera,
        canFlipCamera: _cameraService.canFlipCamera,
      );
      await _startStream();
    } catch (e) {
      if (_disposed) return;
      state = state.copyWith(errorMessage: 'Unable to switch camera: $e');
    }
  }

  /// Captures a clean un-boxed selfie on manual shutter press.
  Future<String?> captureManual() async {
    if (state.isCapturing || !state.isCameraReady) return null;
    _trigger.markExternalCapture(DateTime.now());
    return _snapPhoto();
  }

  Future<String?> _snapPhoto() async {
    if (state.isCapturing || _disposed) return null;
    state = state.copyWith(isCapturing: true, clearError: true);

    try {
      await _triggerFeedback();
      final photo = await _cameraService.takeCleanPhoto();
      if (_disposed) return null;

      bool saved = false;
      String? saveError;
      try {
        await _galleryService.saveImage(photo.path);
        saved = true;
      } catch (e) {
        saveError = 'Captured, but could not save to gallery: $e';
      }

      if (_disposed) return null;
      _startCooldownRefreshTimer();

      final newShot = CapturedShot(
        path: photo.path,
        label: 'Shot ${_nextShotNumber++}',
        savedToGallery: saved,
      );
      final updatedShots = [...state.recentCaptures, newShot];

      state = state.copyWith(
        isCapturing: false,
        recentCaptures: updatedShots,
        selectedShotIndex: updatedShots.length - 1,
        capturedCount: state.capturedCount + 1,
        errorMessage: saveError,
        tick: TriggerTick(
          phase: TriggerPhase.idle,
          holdCount: 0,
          progress: 0.0,
          shouldCapture: false,
          cooldownLeft: _trigger.cooldown,
        ),
      );
      return photo.path;
    } catch (e) {
      if (_disposed) return null;
      state = state.copyWith(
        isCapturing: false,
        errorMessage: 'Failed to capture photo: $e',
      );
      await _startStream();
      return null;
    }
  }

  void _deleteTempFile(String path) {
    try {
      final file = File(path);
      if (file.existsSync()) {
        file.deleteSync();
      }
    } catch (_) {
      // Ignore temporary cache cleanup failures.
    }
  }

  Future<void> _triggerFeedback() async {
    state = state.copyWith(flashVisible: true);
    _flashTimer?.cancel();
    _flashTimer = Timer(const Duration(milliseconds: 180), () {
      if (!_disposed) {
        state = state.copyWith(flashVisible: false);
      }
    });

    try {
      if (await Vibration.hasVibrator()) {
        await Vibration.vibrate(duration: 60);
      }
    } catch (_) {
      // Ignore haptic errors on devices without vibrator support.
    }
  }

  void _startCooldownRefreshTimer() {
    _cooldownTimer?.cancel();
    _cooldownTimer = Timer.periodic(const Duration(milliseconds: 500), (timer) {
      if (_disposed) {
        timer.cancel();
        return;
      }
      final left = state.tick.cooldownLeft - const Duration(milliseconds: 500);
      if (left <= Duration.zero) {
        timer.cancel();
        if (state.tick.phase == TriggerPhase.idle && state.autoSmileEnabled) {
          state = state.copyWith(
            tick: const TriggerTick(
              phase: TriggerPhase.noFace,
              holdCount: 0,
              progress: 0.0,
              shouldCapture: false,
            ),
          );
        }
      } else if (state.tick.phase == TriggerPhase.idle) {
        state = state.copyWith(
          tick: TriggerTick(
            phase: TriggerPhase.idle,
            holdCount: 0,
            progress: 0.0,
            shouldCapture: false,
            cooldownLeft: left,
          ),
        );
      }
    });
  }
}
