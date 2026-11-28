/// Centralized detection configuration constants.
///
/// Every threshold and parameter from `spec_sheet_v1.0.md` and Hamza's
/// finalized `Detection_Spec_Sheet.md` (`vFinal`) lives here so swapping
/// presets or tuning values requires editing only this file.
class DetectionConfig {
  const DetectionConfig({
    required this.inferenceWidth,
    required this.useHistEqualization,
    required this.lowLightThreshold,
    required this.faceScaleFactor,
    required this.faceMinNeighbors,
    required this.faceMinSize,
    required this.mouthRoiX,
    required this.mouthRoiY,
    required this.mouthRoiW,
    required this.mouthRoiH,
    required this.smileScaleFactor,
    required this.smileMinNeighbors,
    required this.smileMinWidth,
    required this.smileMinHeight,
    required this.requiredSmileFrames,
    required this.frameDecayStep,
    required this.cooldownSeconds,
  });

  /// Target frame width (px) before grayscale inference; aspect ratio kept.
  final int inferenceWidth;

  /// Whether to run `equalizeHist` on the grayscale frame.
  final bool useHistEqualization;

  /// Mean pixel brightness (0..255) below which low-light warning triggers.
  final double lowLightThreshold;

  /// Pyramid scale step for `haarcascade_frontalface_default.xml`.
  final double faceScaleFactor;

  /// Neighbor threshold for face detection.
  final int faceMinNeighbors;

  /// Minimum square face box side length in pixels.
  final int faceMinSize;

  /// Lower-face Mouth ROI offsets & ratios relative to detected face box.
  final double mouthRoiX;
  final double mouthRoiY;
  final double mouthRoiW;
  final double mouthRoiH;

  /// Pyramid scale step for `haarcascade_smile.xml`.
  final double smileScaleFactor;

  /// Neighbor threshold for smile detection.
  final int smileMinNeighbors;

  /// Minimum smile bounding box size inside the mouth ROI.
  final int smileMinWidth;
  final int smileMinHeight;

  /// Consecutive/accumulated positive frames needed to trigger capture.
  final int requiredSmileFrames;

  /// Amount to decay hold count when face is present without a smile.
  final int frameDecayStep;

  /// Cooldown duration after each automatic capture.
  final double cooldownSeconds;

  /// Initial baseline values from `spec_sheet_v1.0.md`.
  static const v1 = DetectionConfig(
    inferenceWidth: 480,
    useHistEqualization: true,
    lowLightThreshold: 45,
    faceScaleFactor: 1.15,
    faceMinNeighbors: 5,
    faceMinSize: 100,
    mouthRoiX: 0.0,
    mouthRoiY: 0.5,
    mouthRoiW: 1.0,
    mouthRoiH: 0.5,
    smileScaleFactor: 1.70,
    smileMinNeighbors: 22,
    smileMinWidth: 25,
    smileMinHeight: 25,
    requiredSmileFrames: 6,
    frameDecayStep: 1,
    cooldownSeconds: 3.0,
  );

  /// Finalized Haar parameters from Hamza's `Detection_Spec_Sheet.md`.
  static const vFinal = DetectionConfig(
    inferenceWidth: 480,
    useHistEqualization: true,
    lowLightThreshold: 45,
    faceScaleFactor: 1.1,
    faceMinNeighbors: 5,
    faceMinSize: 80,
    mouthRoiX: 0.0,
    mouthRoiY: 0.5,
    mouthRoiW: 1.0,
    mouthRoiH: 0.5,
    smileScaleFactor: 1.8,
    smileMinNeighbors: 28,
    smileMinWidth: 32,
    smileMinHeight: 16,
    requiredSmileFrames: 6,
    frameDecayStep: 1,
    cooldownSeconds: 3.0,
  );

  /// Active spec used throughout the app.
  static const DetectionConfig current = vFinal;
}
