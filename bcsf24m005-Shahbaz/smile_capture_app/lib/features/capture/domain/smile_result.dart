/// Normalized face bounding box (0..1) in upright preview coordinates.
class FaceBox {
  const FaceBox({
    required this.left,
    required this.top,
    required this.width,
    required this.height,
  });

  final double left;
  final double top;
  final double width;
  final double height;
}

/// Output produced by any [SmileDetector] implementation for one frame.
class SmileResult {
  const SmileResult({
    required this.faceFound,
    required this.smileFound,
    this.isLowLight = false,
    this.faceBox,
    this.confidence,
    this.statusHint,
  });

  const SmileResult.noFace({bool isLowLight = false})
      : this(
          faceFound: false,
          smileFound: false,
          isLowLight: isLowLight,
        );

  final bool faceFound;
  final bool smileFound;
  final bool isLowLight;
  final FaceBox? faceBox;

  /// Optional continuous smile confidence (0..1) for CNN/FER adapters.
  final double? confidence;

  /// Optional detector-specific diagnostic hint (e.g., "Mouth open").
  final String? statusHint;
}
