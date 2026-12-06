# Smile Capture — Version 1 Journey (Brief Notes)

## What We Built Till Now
- **Folder**: `bcsf24m037-Faizan/` — 100% offline web app (`index.html`, `style.css`, `app.js`, `cascades.js`, `detection.js`, `capture.js`, `sw.js`, `manifest.json`, `models/`).
- **Working Flow**:
  - Live webcam feed via `getUserMedia` into hidden raw `<video>` + mirrored `<canvas>` preview (`Start`, `Stop`, `Switch Camera`).
  - Real-time lighting check (`Too dark` / `Good light` / `Too bright`), face centering guide, 6-frame circular progress ring (`Center face` -> `Face detected` -> `Hold smile...` -> `Smile locked` -> `Captured!`).
  - Auto-smile capture + manual `Take Photo`, shutter flash + Web Audio shutter sound, gallery preview with `Retake`, `Delete`, `Undo`, `Download`, and mirror-save toggle.
  - Studio UI (`Camera Studio`, `Home`, `My Gallery`, `Settings` with Light/Dark theme) + offline Service Worker (`sw.js`).

---

## Problems I Faced & How We Solved Them

### 1. Desktop UI Scrolling & Shrinked Screen (Stage 1)
- **Problem**: Main capture button wasn't visible without scrolling first, and after resizing the screen looked shrinked.
- **Fix**: Adjusted desktop grid/viewport layout so preview + action buttons fit cleanly on screen without scrolling while staying responsive on mobile.

### 2. "Page Unresponsive" Freeze After OpenCV.js Setup (Stage 3 / 4)
- **Problem**: Browser froze right after OpenCV.js loaded (`Page Unresponsive`), and retrying gave `"still the same error"`.
- **Fix**: OpenCV.js `4.10.0` exposes a fake `.then()` on `window.cv` that loops forever if awaited as a Promise, and `cv.Size` objects don't have `.delete()`. Removed the pseudo-`.then`, switched to `onRuntimeInitialized`, and only freed `cv.Mat` and `RectVector` objects.

### 3. Only Face Detected, Smile Not Showing (Stage 4)
- **Problem**: Live video + face box worked, but `haarcascade_smile.xml` never triggered `SMILE_DETECTED` / `SMILE_LOCKED`.
- **Fix**: `haarcascade_smile.xml` expects a `2:1` mouth ratio (`36x18`), while square `25x25` size + strict `scaleFactor: 1.70` / `minNeighbors: 22` + full-frame `equalizeHist` washed out webcam mouth boxes. Cropped lower-face mouth ROI locally with `2:1` sizing and proper scale/neighbors.

### 4. Offline Structure & Spec Mismatch
- **Problem**: Cascade/OpenCV files were in `assets/` instead of `models/`, and thresholds were scattered across JS files.
- **Fix**: Moved OpenCV + cascades into `models/`, put all thresholds in `window.SPEC_SHEET` at the top of `app.js`, fixed mirrored preview vs raw `<video>` clean capture, and added `sw.js` for full offline run.

### 5. UI Redesign to Match Reference Mockup
- **Problem**: Needed the clean blue/white + navy Studio UI (`Home`, `Camera Studio`, `My Gallery`, `Settings`, `Allow Camera Access` prompt, Light/Dark mode).
- **Fix**: Updated `index.html`, `style.css`, and `app.js` navigation/theme sync while keeping all Stage 2–5 DOM IDs and detection/gallery hooks working.

### 6. Simple Smile Still Wasn't Working (Haar vs AI Model)
- **Problem**: Simple/natural closed-mouth smiles failed (Haar needed a huge grin because `minNeighbors: 24` and bright-light skip blocked light smiles, and Haar can't separate grinning from talking/open mouth).
- **Fix**: Used the clue from our AI developer's Python script (`YuNet + MobileFaceNet`). Confirmed local `models/opencv.js` supports `cv.FaceDetectorYN` + `cv.readNetFromONNX`, saved `face_detection_yunet_2023mar.onnx` and `facial_expression_recognition_mobilefacenet_2022july.onnx` offline in `models/`, and wired 5-landmark face alignment + MobileFaceNet (`happy` vs `surprised` + mouth-width ratio `>= 0.26` + EMA smoothing) in `cascades.js` and `detection.js` — keeping Haar XMLs in `models/` for course handoff and fallback.
