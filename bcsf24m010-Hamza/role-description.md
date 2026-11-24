## Role Description


You have to build and tune the offline smile-detection pipeline in Python using OpenCV's pre-trained Haar Cascade models (haarcascade_frontalface_default.xml and haarcascade_smile.xml). Since raw smile cascades are noisy, you    lighting normalization, lower-face ROI cropping, parameter tuning (scaleFactor, minNeighbors), and frame-hold rules to eliminate false triggers. The final deliverable is an offline handoff package containing the two .xml model files, the finalized Detection Spec Sheet, and a working .py reference script.



# Step-by-Step Execution Guide (Ready to Start)

## 1. AI/ML Developer (Python + OpenCV)

1. **Set up environment:** Create a Python virtual environment, install `opencv-python`, and locate the two built-in `.xml` files (`cv2.data.haarcascades`).
2. **Build basic webcam loop:** Write a `.py` script that opens the webcam, converts each frame to grayscale, applies lighting equalization (`cv2.equalizeHist`), and draws a box around detected faces.
3. **Add mouth-crop & smile check:** Crop only the bottom 50% of the detected face box and run `smile_cascade.detectMultiScale()` inside it so eyes or background items never trigger false smiles.
4. **Tune parameters in real conditions:** Test in bright light, dim rooms, with glasses, and while talking. Adjust `scaleFactor` and `minNeighbors` until genuine smiles trigger cleanly without false positives.
5. **Add frame-hold & cooldown logic:** Require 6 consecutive smiling frames before saving a clean (un-boxed) photo, followed by a 3-second cooldown so it doesn't take burst duplicates.
6. **Package final handoff:** Deliver the two `.xml` files, the working `.py` script, and the updated Detection Spec Sheet with your finalized numbers.



## Deadline for all the 6 tasks is December 4, 2026 , 23:59.