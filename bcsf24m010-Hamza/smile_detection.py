"""
Smile capture using YuNet face detection + MobileFaceNet expression
recognition (happy vs surprised / talking / grimace).

Haar XML files stay in ./models for the course handoff. They are not
used for the smile decision — Haar cannot tell a grin from an open mouth.

Press Q to quit. Clean JPEGs are saved in ./captures.
"""

from __future__ import annotations

import os
import time
from datetime import datetime

import cv2
import numpy as np


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.join(BASE_DIR, "models")
CAPTURE_FOLDER = os.path.join(BASE_DIR, "captures")

YUNET_MODEL = os.path.join(MODELS_DIR, "face_detection_yunet_2023mar.onnx")
FER_MODEL = os.path.join(
    MODELS_DIR, "facial_expression_recognition_mobilefacenet_2022july.onnx"
)

EXPRESSIONS = [
    "angry",
    "disgust",
    "fearful",
    "happy",
    "neutral",
    "sad",
    "surprised",
]
HAPPY_ID = 3
SURPRISED_ID = 6

# Alignment targets used by the official OpenCV Zoo FER model (112x112).
STD_POINTS = np.array(
    [
        [38.2946, 51.6963],
        [73.5318, 51.5014],
        [56.0252, 71.7366],
        [41.5493, 92.3655],
        [70.7299, 92.2041],
    ],
    dtype=np.float64,
)

MIN_HAPPY_PROB = 0.58
MAX_SURPRISED_PROB = 0.20
MOUTH_WIDTH_MIN = 0.26
EMA_ALPHA = 0.40
REQUIRED_FRAMES = 10
COOLDOWN_SECONDS = 3.0
YUNET_SCORE = 0.75

WINDOW_NAME = "Smile Capture"


def softmax(logits: np.ndarray) -> np.ndarray:
    z = logits.astype(np.float64).ravel()
    z = z - z.max()
    e = np.exp(z)
    return e / e.sum()


def align_face(bgr: np.ndarray, landmarks5: np.ndarray) -> np.ndarray:
    src = landmarks5.astype(np.float64)
    dst = STD_POINTS
    tfm, _ = cv2.estimateAffinePartial2D(src, dst, method=cv2.LMEDS)
    if tfm is None:
        tfm, _ = cv2.estimateAffinePartial2D(src, dst, method=cv2.RANSAC)
    if tfm is None:
        raise RuntimeError("Could not align face")
    return cv2.warpAffine(bgr, tfm, (112, 112), flags=cv2.INTER_LINEAR)


class FaceDetector:
    def __init__(self, model_path: str) -> None:
        if not os.path.isfile(model_path):
            raise FileNotFoundError(model_path)
        self._net = cv2.FaceDetectorYN.create(
            model_path, "", (320, 320), YUNET_SCORE, 0.3, 5000
        )
        self._size = (320, 320)

    def detect(self, bgr: np.ndarray) -> np.ndarray | None:
        h, w = bgr.shape[:2]
        size = (w, h)
        if size != self._size:
            self._net.setInputSize(size)
            self._size = size
        _, faces = self._net.detect(bgr)
        if faces is None or len(faces) == 0:
            return None
        return max(faces, key=lambda f: float(f[2] * f[3]))


class ExpressionNet:
    def __init__(self, model_path: str) -> None:
        if not os.path.isfile(model_path):
            raise FileNotFoundError(model_path)
        self._net = cv2.dnn.readNet(model_path)
        self._net.setPreferableBackend(cv2.dnn.DNN_BACKEND_OPENCV)
        self._net.setPreferableTarget(cv2.dnn.DNN_TARGET_CPU)

    def predict(self, bgr: np.ndarray, landmarks5: np.ndarray) -> np.ndarray:
        aligned = align_face(bgr, landmarks5)
        rgb = cv2.cvtColor(aligned, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        rgb = (rgb - 0.5) / 0.5
        blob = cv2.dnn.blobFromImage(rgb)
        self._net.setInput(blob, "data")
        out = self._net.forward("label")
        return softmax(np.asarray(out))


def is_genuine_smile(
    probs: np.ndarray,
    happy_ema: float,
    mouth_width_ratio: float,
) -> tuple[bool, str]:
    happy = float(probs[HAPPY_ID])
    surprised = float(probs[SURPRISED_ID])
    top = int(np.argmax(probs))
    top_name = EXPRESSIONS[top]

    if mouth_width_ratio < MOUTH_WIDTH_MIN:
        return False, "Smile wider"
    if surprised >= MAX_SURPRISED_PROB or top_name == "surprised":
        return False, "Mouth open - not a smile"
    if top_name == "neutral":
        return False, "Face locked - smile"
    if top != HAPPY_ID:
        return False, "Not a smile"
    if happy < MIN_HAPPY_PROB or happy_ema < MIN_HAPPY_PROB - 0.08:
        return False, "Smile a bit more"
    return True, "Smile confirmed - hold"


def open_camera() -> cv2.VideoCapture:
    camera = cv2.VideoCapture(0, cv2.CAP_DSHOW)
    if not camera.isOpened():
        camera = cv2.VideoCapture(0)
    if not camera.isOpened():
        raise RuntimeError("Cannot open webcam. Check connection or permissions.")
    camera.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    camera.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
    return camera


def draw_panel(frame: np.ndarray, x: int, y: int, w: int, h: int, alpha: float = 0.55) -> None:
    overlay = frame.copy()
    cv2.rectangle(overlay, (x, y), (x + w, y + h), (22, 22, 22), -1)
    cv2.addWeighted(overlay, alpha, frame, 1.0 - alpha, 0, frame)


def put_label(
    frame: np.ndarray,
    text: str,
    origin: tuple[int, int],
    color: tuple[int, int, int],
    scale: float = 0.62,
    thickness: int = 1,
) -> None:
    cv2.putText(
        frame, text, origin, cv2.FONT_HERSHEY_SIMPLEX,
        scale, color, thickness, cv2.LINE_AA,
    )


def draw_hud(
    frame: np.ndarray,
    status: str,
    status_color: tuple[int, int, int],
    hold: int,
    photos: int,
    cooldown: float,
    happy: float,
    in_cooldown: bool,
) -> None:
    h, w = frame.shape[:2]
    draw_panel(frame, 12, 12, w - 24, 86)
    put_label(frame, status, (28, 42), status_color, 0.70, 2)
    put_label(frame, f"Photos  {photos}", (28, 68), (210, 210, 210), 0.5, 1)
    if in_cooldown:
        put_label(frame, f"Wait  {cooldown:.1f}s", (200, 68), (180, 180, 180), 0.5, 1)
    else:
        put_label(
            frame,
            f"Hold  {min(hold, REQUIRED_FRAMES)}/{REQUIRED_FRAMES}",
            (200, 68), (210, 210, 210), 0.5, 1,
        )
    put_label(frame, f"Happy  {happy:.0%}", (360, 68), (160, 160, 160), 0.5, 1)

    bar_x, bar_y, bar_w, bar_h = 28, 78, w - 64, 8
    cv2.rectangle(frame, (bar_x, bar_y), (bar_x + bar_w, bar_y + bar_h), (55, 55, 55), -1)
    if in_cooldown:
        fill = int(bar_w * (1.0 - cooldown / COOLDOWN_SECONDS))
        color = (90, 90, 90)
    else:
        fill = int(bar_w * min(hold, REQUIRED_FRAMES) / REQUIRED_FRAMES)
        color = status_color
    if fill > 0:
        cv2.rectangle(frame, (bar_x, bar_y), (bar_x + fill, bar_y + bar_h), color, -1)
    put_label(frame, "Q  quit", (w - 92, h - 18), (170, 170, 170), 0.45, 1)


def draw_landmarks(frame: np.ndarray, face: np.ndarray, genuine: bool) -> None:
    x, y, fw, fh = [int(v) for v in face[:4]]
    color = (80, 200, 120) if genuine else (230, 230, 230)
    cv2.rectangle(frame, (x, y), (x + fw, y + fh), color, 1, cv2.LINE_AA)
    pts = face[4:14].reshape(5, 2).astype(int)
    for px, py in pts:
        cv2.circle(frame, (px, py), 2, color, -1, cv2.LINE_AA)
    mouth = pts[3:5]
    mx0, my0 = mouth.min(axis=0)
    mx1, my1 = mouth.max(axis=0)
    pad_x = max(8, (mx1 - mx0) // 4)
    pad_y = max(10, int((mx1 - mx0) * 0.45))
    box_color = (80, 200, 120) if genuine else (70, 90, 200)
    cv2.rectangle(
        frame,
        (mx0 - pad_x, my0 - pad_y // 2),
        (mx1 + pad_x, my1 + pad_y),
        box_color,
        2 if genuine else 1,
        cv2.LINE_AA,
    )


def main() -> None:
    os.makedirs(CAPTURE_FOLDER, exist_ok=True)
    detector = FaceDetector(YUNET_MODEL)
    fer = ExpressionNet(FER_MODEL)
    camera = open_camera()

    smile_hold = 0
    last_capture = 0.0
    photo_count = 0
    flash_until = 0.0
    happy_ema = 0.0

    print("[INFO] YuNet + expression model loaded")
    print("[INFO] Webcam started - press Q to quit")

    try:
        while True:
            ok, frame = camera.read()
            if not ok:
                print("[WARNING] Webcam frame dropped")
                break

            frame = cv2.flip(frame, 1)
            clean = frame.copy()
            now = time.monotonic()
            cooldown_left = max(0.0, COOLDOWN_SECONDS - (now - last_capture))
            in_cooldown = cooldown_left > 0.0 and last_capture > 0.0

            genuine = False
            happy_p = 0.0
            status = "Look at the camera"
            status_color = (200, 200, 200)

            face = detector.detect(frame)
            if face is None:
                smile_hold = 0
                happy_ema = 0.0
            else:
                landmarks5 = face[4:14].reshape(5, 2)
                fw = float(face[2])
                mouth = landmarks5[3:5]
                mouth_w = float(np.linalg.norm(mouth[0] - mouth[1]) / max(fw, 1.0))

                try:
                    probs = fer.predict(frame, landmarks5)
                except RuntimeError:
                    smile_hold = 0
                    status = "Face the camera"
                    status_color = (70, 90, 200)
                    draw_landmarks(frame, face, False)
                else:
                    happy_p = float(probs[HAPPY_ID])
                    happy_ema = (
                        happy_p
                        if happy_ema == 0.0
                        else EMA_ALPHA * happy_p + (1.0 - EMA_ALPHA) * happy_ema
                    )
                    genuine, status = is_genuine_smile(probs, happy_ema, mouth_w)

                    status_color = (80, 200, 120) if genuine else (70, 90, 200)
                    if status == "Face locked - smile":
                        status_color = (210, 200, 160)
                    draw_landmarks(frame, face, genuine)

            if in_cooldown:
                smile_hold = 0
                genuine = False
                status = "Saved - wait 3s"
                status_color = (180, 180, 180)
            elif genuine:
                smile_hold += 1
                status = "Smile confirmed - hold"
                status_color = (80, 200, 120)
            else:
                smile_hold = 0

            if genuine and not in_cooldown and smile_hold >= REQUIRED_FRAMES:
                name = datetime.now().strftime("smile_%Y%m%d_%H%M%S_%f.jpg")
                path = os.path.join(CAPTURE_FOLDER, name)
                if cv2.imwrite(path, clean):
                    photo_count += 1
                    last_capture = time.monotonic()
                    smile_hold = 0
                    flash_until = last_capture + 0.18
                    print(f"[SUCCESS] {path}")
                else:
                    print("[ERROR] Could not save photograph")

            if now < flash_until:
                white = np.full_like(frame, 255)
                cv2.addWeighted(white, 0.28, frame, 0.72, 0, frame)
                status = "Captured"
                status_color = (80, 200, 120)

            draw_hud(
                frame, status, status_color, smile_hold, photo_count,
                cooldown_left, happy_ema, in_cooldown,
            )
            cv2.imshow(WINDOW_NAME, frame)
            if cv2.waitKey(1) & 0xFF in (ord("q"), ord("Q")):
                break
    finally:
        camera.release()
        cv2.destroyAllWindows()
        print("[INFO] Webcam stopped")
        print(f"[INFO] Total photos captured: {photo_count}")


if __name__ == "__main__":
    main()

