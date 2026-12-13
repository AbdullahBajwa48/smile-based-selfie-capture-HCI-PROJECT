# Detection Spec Sheet — Offline Smile Pipeline (Python reference)

**Owner:** bcsf24m010 Hamza (AI/ML)  
**Script:** `smile_detection.py`

Haar XML files are in `models/` for the course handoff and for Web/Flutter. The Python camera app uses YuNet + expression recognition because Haar fires on teeth, not on a real smile.

## Runtime models (Python)

| Role | File |
|------|------|
| Face + 5 landmarks | `models/face_detection_yunet_2023mar.onnx` |
| Expression | `models/facial_expression_recognition_mobilefacenet_2022july.onnx` |

A frame is a smile only if: top class is **happy**, happy ≥ **0.58**, smoothed happy ≥ **0.50**, surprised < **0.20**, mouth width / face width ≥ **0.26**, then **10** consecutive frames, then **3.0 s** cooldown. Saved JPEGs are un-boxed.

## Haar numbers for Web / Flutter (copy these)

Use these in the browser and Flutter pipelines (they cannot load the ONNX FER model the same way):

| Setting | Value |
|---------|--------|
| Face `scaleFactor` | 1.1 |
| Face `minNeighbors` | 5 |
| Face `minSize` | (80, 80) |
| Smile `scaleFactor` | 1.8 |
| Smile `minNeighbors` | 28 |
| Smile `minSize` | (32, 16) |
| Lighting | grayscale + `equalizeHist` |
| ROI | bottom 50% of the face box |
| Hold | 6 consecutive smile frames (8 if still noisy) |
| Cooldown | 3.0 seconds |
| Save | original frame, no boxes |

Run: `pip install -r requirements.txt` then `python smile_detection.py`. Press Q to quit.
