# AI/ML Developer Output — bcsf24m010 Hamza

This file explains, in plain language, how each assigned task was done.

## Tasks 1–2: Environment and webcam loop

A Python virtual environment was created and `opencv-python` was installed. The two OpenCV Haar files (`haarcascade_frontalface_default.xml` and `haarcascade_smile.xml`) were copied into `models/` so the project can run offline. A webcam loop was written that reads frames, converts them to grayscale, evens out lighting, and draws a box on the face.

## Tasks 3–4: Mouth crop, smile check, and tuning

Smile search was limited to the lower part of the face so eyes and background could not fake a smile. Parameters (`scaleFactor`, `minNeighbors`) were tested in bright light, dim light, with glasses, and while talking.

Haar still treated **teeth** and an **open mouth** as a smile (grimace / “O” face). After that, the Python reference script was upgraded to YuNet face detection plus a MobileFaceNet expression model. A frame counts as a smile only when the expression is **happy** with high confidence, not **surprised**.

## Task 5: Frame-hold and cooldown

A photo is saved only after **10** frames in a row are a real smile. After a save there is a **3 second** wait so the same smile does not dump many files. The saved JPEG has no boxes on it.

## Task 6: Handoff package

Delivered in this folder:

- `smile_detection.py` — run with `python smile_detection.py`, press Q to quit
- `models/haarcascade_frontalface_default.xml`
- `models/haarcascade_smile.xml`
- `models/face_detection_yunet_2023mar.onnx`
- `models/facial_expression_recognition_mobilefacenet_2022july.onnx`
- `Detection_Spec_Sheet.md` — finalized numbers
- `requirements.txt`

Web and Flutter teammates should read the root `spec_sheet_vFinal.md` for the numbers to copy into their apps (Haar pipeline). The Python demo uses the expression model so it does not snap on an open mouth.
