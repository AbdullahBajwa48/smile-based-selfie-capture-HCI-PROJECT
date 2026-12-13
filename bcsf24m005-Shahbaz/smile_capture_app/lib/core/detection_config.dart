/// Centralized detection configuration constants.
///
/// Holds all Spec Sheet parameters:
/// - `v1`: initial Haar baseline (`spec_sheet_v1.0.md`)
/// - `vFinal`: tuned Haar fallback (`Detection_Spec_Sheet.md`)
/// - `fer`: finalized YuNet + MobileFaceNet ONNX pipeline (`smile_detection.py`)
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
    this.yunetScoreThreshold = 0.75,
    this.minHappyProb = 0.58,
    this.minHappyEma = 0.50,
    this.emaAlpha = 0.40,
    this.maxSurprisedProb = 0.20,
    this.minMouthWidthRatio = 0.26,
  });

  final int inferenceWidth;
  final bool useHistEqualization;
  final double lowLightThreshold;

  // Haar cascade parameters
  final double faceScaleFactor;
  final int faceMinNeighbors;
  final int faceMinSize;
  final double mouthRoiX;
  final double mouthRoiY;
  final double mouthRoiW;
  final double mouthRoiH;
  final double smileScaleFactor;
  final int smileMinNeighbors;
  final int smileMinWidth;
  final int smileMinHeight;

  // Trigger & cooldown parameters
  final int requiredSmileFrames;
  final int frameDecayStep;
  final double cooldownSeconds;

  // YuNet + MobileFaceNet FER ONNX parameters (Hamza smile_detection.py)
  final double yunetScoreThreshold;
  final double minHappyProb;
  final double minHappyEma;
  final double emaAlpha;
  final double maxSurprisedProb;
  final double minMouthWidthRatio;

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

  /// Tuned Haar parameters from Hamza's `Detection_Spec_Sheet.md`.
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

  /// Finalized YuNet + MobileFaceNet FER ONNX settings from Hamza's `smile_detection.py`.
  static const fer = DetectionConfig(
    inferenceWidth: 480,
    useHistEqualization: false,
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
    requiredSmileFrames: 10,
    frameDecayStep: 10,
    cooldownSeconds: 3.0,
    yunetScoreThreshold: 0.75,
    minHappyProb: 0.58,
    minHappyEma: 0.50,
    emaAlpha: 0.40,
    maxSurprisedProb: 0.20,
    minMouthWidthRatio: 0.26,
  );

  /// Active default spec (YuNet + MobileFaceNet FER ONNX).
  static const DetectionConfig current = fer;
}
