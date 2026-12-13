import 'dart:async';

import 'package:camera/camera.dart';

import '../domain/camera_frame.dart';

/// Manages device camera lifecycle, front/back lens switching, frame streaming,
/// and clean JPEG still capture.
class CameraService {
  CameraController? _controller;
  List<CameraDescription> _cameras = const [];
  int _activeIndex = 0;
  bool _streaming = false;

  CameraController? get controller => _controller;

  bool get isInitialized => _controller?.value.isInitialized ?? false;

  bool get isFrontCamera {
    if (_cameras.isEmpty) return true;
    return _cameras[_activeIndex].lensDirection == CameraLensDirection.front;
  }

  bool get canFlipCamera => _cameras.length > 1;

  /// Discovers cameras and opens the front selfie camera by default.
  Future<void> initialize({CameraLensDirection preferred = CameraLensDirection.front}) async {
    _cameras = await availableCameras();
    if (_cameras.isEmpty) {
      throw StateError('No cameras available on this device.');
    }

    final preferredIndex = _cameras.indexWhere(
      (c) => c.lensDirection == preferred,
    );
    _activeIndex = preferredIndex >= 0 ? preferredIndex : 0;
    await _openCamera(_cameras[_activeIndex]);
  }

  Future<void> _openCamera(CameraDescription description) async {
    await stopImageStream();
    await _controller?.dispose();
    _controller = null;

    CameraController? next;
    try {
      next = CameraController(
        description,
        ResolutionPreset.high,
        enableAudio: false,
        imageFormatGroup: ImageFormatGroup.yuv420,
      );
      await next.initialize();
    } catch (_) {
      await next?.dispose();
      next = CameraController(
        description,
        ResolutionPreset.medium,
        enableAudio: false,
        imageFormatGroup: ImageFormatGroup.yuv420,
      );
      await next.initialize();
    }

    _controller = next;
  }

  /// Switches between front and rear cameras when multiple lenses exist.
  Future<void> flipCamera() async {
    if (_cameras.length < 2) return;
    final currentDir = _cameras[_activeIndex].lensDirection;
    final targetDir = currentDir == CameraLensDirection.front
        ? CameraLensDirection.back
        : CameraLensDirection.front;

    final nextIdx = _cameras.indexWhere((c) => c.lensDirection == targetDir);
    _activeIndex = nextIdx >= 0 ? nextIdx : (_activeIndex + 1) % _cameras.length;
    await _openCamera(_cameras[_activeIndex]);
  }

  /// Begins streaming frames mapped into pure-Dart [CameraFrame] objects.
  Future<void> startImageStream(void Function(CameraFrame frame) onFrame) async {
    final ctrl = _controller;
    if (ctrl == null || !ctrl.value.isInitialized || _streaming) return;

    _streaming = true;
    await ctrl.startImageStream((image) {
      final mapped = _mapCameraImage(image, ctrl.description);
      if (mapped != null) {
        onFrame(mapped);
      }
    });
  }

  Future<void> stopImageStream() async {
    final ctrl = _controller;
    if (ctrl == null || !_streaming) return;
    _streaming = false;
    if (ctrl.value.isStreamingImages) {
      await ctrl.stopImageStream();
    }
  }

  /// Captures a clean un-boxed JPEG photo from the active camera.
  Future<XFile> takeCleanPhoto() async {
    final ctrl = _controller;
    if (ctrl == null || !ctrl.value.isInitialized) {
      throw StateError('Camera is not initialized.');
    }

    // Pause stream during still capture for reliability across Android CameraX/Camera2.
    final wasStreaming = _streaming || ctrl.value.isStreamingImages;
    if (wasStreaming) {
      await stopImageStream();
    }

    return await ctrl.takePicture();
  }

  CameraFrame? _mapCameraImage(
    CameraImage image,
    CameraDescription description,
  ) {
    if (image.planes.isEmpty) return null;

    final format = switch (image.format.group) {
      ImageFormatGroup.bgra8888 => CameraFrameFormat.bgra8888,
      ImageFormatGroup.nv21 => CameraFrameFormat.nv21,
      _ => CameraFrameFormat.yuv420,
    };

    final yPlane = image.planes[0];
    final uPlane = image.planes.length > 1 ? image.planes[1] : null;
    final vPlane = image.planes.length > 2 ? image.planes[2] : null;

    return CameraFrame(
      width: image.width,
      height: image.height,
      sensorOrientation: description.sensorOrientation,
      isFrontCamera: description.lensDirection == CameraLensDirection.front,
      format: format,
      yBytes: yPlane.bytes,
      yRowStride: yPlane.bytesPerRow,
      uBytes: uPlane?.bytes,
      vBytes: vPlane?.bytes,
      uvRowStride: uPlane?.bytesPerRow ?? 0,
      uvPixelStride: uPlane?.bytesPerPixel ?? 1,
    );
  }

  Future<void> dispose() async {
    await stopImageStream();
    await _controller?.dispose();
    _controller = null;
  }
}
