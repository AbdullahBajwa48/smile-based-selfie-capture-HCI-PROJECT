#### Smile Detection Spec Sheet — v1.0 (Baseline)

**Status:** Initial v1.0 Baseline (For immediate Web & Flutter development; AI/ML Dev will lock final tuned values in vFinal)
**Models Required (Standard OpenCV Built-ins):** 

* haarcascade_frontalface_default.xml
* haarcascade_smile.xml

#### 1. Configuration Constants (Copy-Paste Defaults)

Web (config.js) and Flutter (detection_config.dart) developers should define these exact variables at the top of their detection module so updating to vFinal takes 1 minute: 

text

// --- Preprocessing ---
INFERENCE_WIDTH         = 480       // Resize input width (px); keep aspect ratio
USE_HIST_EQUALIZATION   = true      // Apply equalizeHist() on grayscale frame
LOW_LIGHT_THRESHOLD     = 45        // Mean pixel brightness (0–255) warning cutoff

// --- Face Cascade (haarcascade_frontalface_default.xml) ---
FACE_SCALE_FACTOR       = 1.15      // Pyramid scale step (> 1.0)
FACE_MIN_NEIGHBORS      = 5         // Higher = fewer false faces, stricter detection
FACE_MIN_SIZE           = 100       // Minimum face box width & height in px (100x100)

// --- Mouth Region of Interest (ROI) Crop (Relative to Face Box x, y, w, h) ---
MOUTH_ROI_X_OFFSET      = 0.00      // roi_x = x + (0.00 * w)
MOUTH_ROI_Y_OFFSET      = 0.50      // roi_y = y + (0.50 * h) -> lower half of face
MOUTH_ROI_WIDTH_RATIO   = 1.00      // roi_w = 1.00 * w
MOUTH_ROI_HEIGHT_RATIO  = 0.50      // roi_h = 0.50 * h

// --- Smile Cascade (haarcascade_smile.xml) ---
SMILE_SCALE_FACTOR      = 1.70      // Pyramid scale step inside mouth ROI
SMILE_MIN_NEIGHBORS     = 22        // High value prevents talking/shadows triggering
SMILE_MIN_SIZE          = 25        // Minimum smile box width & height in px (25x25)

// --- Trigger & Cooldown State Machine ---
REQUIRED_SMILE_FRAMES   = 6         // Consecutive positive frames needed to snap photo
FRAME_DECAY_STEP        = 1         // Subtract 1 (min 0) when smile dips briefly
CAPTURE_COOLDOWN_MS     = 3000      // Pause auto-trigger for 3.0s after capture

Use code with caution.

Copy code text to clipboard.

#### 2. Step-by-Step Frame Pipeline Rules

StepOperationExact Rule
****1. Orientation****
Upright Alignment *(Mobile)*Rotate camera sensor frame to upright portrait (0°) before OpenCV conversion.
****2. Resize****
Downscale for SpeedScale frame width to 480px (proportional height). Keep original full-res frame untouched for final photo capture.
****3. Grayscale****
Color ConversionConvert frame to single-channel 8-bit grayscale (GRAY).
****4. Lighting****
Contrast NormalizationCalculate mean brightness (0–255). If < 45, flag LOW_LIGHT. Run equalizeHist() on the grayscale image.
****5. Face Detect****
faceCascade.detectMultiScaleRun with FACE_SCALE_FACTOR, FACE_MIN_NEIGHBORS, (FACE_MIN_SIZE, FACE_MIN_SIZE). If multiple faces exist, pick the largest area (w * h).
****6. Mouth Crop****
Slice Lower Face ROIExtract sub-rectangle (x, y + 0.5*h, w, 0.5*h) from the equalized grayscale image.
****7. Smile Detect****
smileCascade.detectMultiScaleRun strictly inside the Mouth ROI with SMILE_SCALE_FACTOR, SMILE_MIN_NEIGHBORS, (SMILE_MIN_SIZE, SMILE_MIN_SIZE).

#### 3. Trigger State & UI Mapping Contract

ConditionState CodesmileFrameCount ActionProgress (0.0–1.0)UI Pill Text & Ring State
****Auto-Smile is OFF or in Cooldown****
IDLEReset to 00.0Neutral Ring • "Auto-Smile Off" / "Saved!"
****Mean Brightness < 45 & No Face****
LOW_LIGHTReset to 00.0Amber Ring • "Move to brighter light"
****No Face Detected****
NO_FACEReset to 00.0Gray Ring • "Center your face in the circle"
****Face Found, No Smile****
FACE_READYmax(count - 1, 0)count / 6Soft Emerald Ring • "Good Lighting • Face Centered"
****Face + Smile Found (count < 6)****
SMILINGcount + 1count / 6Filling Emerald Progress • "Hold your smile..."
****Face + Smile Found (count == 6)****
CAPTUREDSnap Photo → Reset 0 → Start 3000ms Cooldown1.0Full Emerald + Flash • "Smile Locked! Capturing..."