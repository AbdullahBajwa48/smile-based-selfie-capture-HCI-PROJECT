# bcsf24m005-Shahbaz/smile_capture_app/AGENTS.md

## Scope
- Work ONLY under `bcsf24m005-Shahbaz/`. Never edit another teammate's folder (`bcsf24m010-Hamza/`, `bcsf24m037-Faizan/`).
- Do not overwrite `bcsf24m005-Shahbaz/role-description.md`.
- Offline-only mobile selfie app: zero network calls for face/smile detection or capture.

## Required Stack
- Core role packages: `camera`, `opencv_dart`, `gal`, `vibration` (plus `path_provider`, `share_plus`).
- App structure: `flutter_riverpod` (state/DI) and `go_router` (routes).
- All Spec Sheet numbers live in `lib/core/detection_config.dart` (`v1` and `vFinal`, `current = vFinal`).
- Haar XMLs live in `assets/models/` and are copied to device storage on launch via `CascadeLoader`.
- Android-only build (`minSdk = 24`), `CAMERA`, `VIBRATE`, and `WRITE_EXTERNAL_STORAGE (maxSdkVersion="29")` in `AndroidManifest.xml`.

## Decoupled Architecture
- Feature-first layout: `lib/features/<feature>/{domain,data,presentation}` and shared modules in `lib/core/`.
- `domain/` is pure Dart (no `flutter`, `opencv_dart`, `camera`, or `gal` imports).
- UI and `CaptureController` depend only on `SmileDetector` and `SmileTrigger` — never directly on OpenCV or Haar.
- New detectors (e.g., YuNet + MobileFaceNet ONNX) plug in by implementing `SmileDetector` and wiring in `lib/core/di/providers.dart` without touching UI or trigger logic.
- Frame hold and cooldown state lives exclusively in `SmileTrigger`.

## Pipeline & UX Rules
- Pipeline: rotate upright using `camera.sensorOrientation`, resize width to `inferenceWidth` (480px), grayscale, check low-light brightness (< `lowLightThreshold`), `equalizeHist`, detect largest face, crop mouth ROI (bottom 50%), detect smile.
- Run detection off the UI thread in a dedicated `Isolate`; drop incoming frames while an inference run is active.
- Saved gallery JPEGs must be clean (no face boxes or overlays drawn on the image).
- Use `SmileTokens` (`ThemeExtension`) and core widgets — avoid raw `Color(...)` or magic spacing numbers in screens.

## Quality & Documentation
- `flutter analyze` and `flutter test` must pass after changes.
- Append plain-language progress notes for each completed task to `../output.md`.
