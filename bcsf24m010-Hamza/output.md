# Detection Spec Sheet — Offline Smile Pipeline

**Project:** Smile Capture  
**Reference script:** `smile_detection.py`  
**Status:** Expression CNN (not Haar) decides the smile

---

## 1. Why Haar was not enough

`haarcascade_smile.xml` fires on **teeth / an open mouth**, not on happiness. A grimace, talking, or an “O” mouth was labeled a smile.

The smile decision now uses OpenCV Zoo **YuNet** (face + 5 landmarks) and **MobileFaceNet FER** (7 expressions). An open mouth is usually **surprised**, not **happy**.

Haar XML files remain in `models/` for the course handoff. They are **not** used at runtime for the capture decision.

---

## 2. Offline models

| Role | File |
|------|------|
| Face + 5 landmarks | `models/face_detection_yunet_2023mar.onnx` |
| Expression (7-class) | `models/facial_expression_recognition_mobilefacenet_2022july.onnx` |
| Course Haar (unused at runtime) | `models/haarcascade_frontalface_default.xml` |
| Course Haar (unused at runtime) | `models/haarcascade_smile.xml` |

FER labels: angry, disgust, fearful, **happy**, neutral, sad, **surprised**.

---

## 3. Preprocessing

| Step | Setting |
|------|---------|
| Preview | Horizontal flip (selfie) |
| Face | YuNet, score **0.75**, largest face |
| Align | Similarity warp of 5 landmarks to 112x112 FER template |
| Color | BGR → RGB, `(x/255 - 0.5) / 0.5` |

---

## 4. Finalized decision rules

A frame is a smile only if **all** of these pass:

| Gate | Value |
|------|--------|
| Top class | **happy** |
| Happy probability | **≥ 0.58** |
| Smoothed happy (EMA α=0.40) | **≥ 0.50** |
| Surprised probability | **< 0.20** |
| Mouth-corner width / face width | **≥ 0.26** |
| Hold | **10 consecutive** passing frames |
| Cooldown | **3.0 s** after each save |

Saved file: un-boxed mirrored JPEG in `captures/`.

---

## 5. What you will see

| HUD | Meaning |
|-----|---------|
| Look at the camera | No face |
| Face locked - smile | Neutral face |
| Mouth open - not a smile | Talking / O-mouth / surprise |
| Smile a bit more | Weak or unstable happy score |
| Smile confirmed - hold | Counting 10/10 |
| Captured | Photo written |
| Saved - wait 3s | Cooldown |
| Happy xx% | Live happy probability (smoothed) |

Green mouth box = accepted. Red = rejected.

---

## 6. How to run

Close any old window (Q), then:

```text
venv\Scripts\activate
python smile_detection.py
```

Smile and **hold still** until the bar fills. Do not keep the mouth in an “O”. Press **Q** to quit. The window stays open so you can take more than one photo.

---

## 7. Layout

```text
Smile_detection_project/
  smile_detection.py
  Detection_Spec_Sheet.md
  requirements.txt
  models/
    face_detection_yunet_2023mar.onnx
    facial_expression_recognition_mobilefacenet_2022july.onnx
    haarcascade_frontalface_default.xml
    haarcascade_smile.xml
  captures/
```

---

## 8. Limits

- Needs a mostly frontal face.
- A huge laugh that looks like surprise can be held back until the mouth settles into a smile.
- Still not a 100% lab-grade emotion system; it is far more accurate than Haar on teeth vs smile.
