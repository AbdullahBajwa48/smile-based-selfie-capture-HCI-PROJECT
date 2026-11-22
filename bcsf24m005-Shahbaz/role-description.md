    #### Role Description: AI/ML Developer (Computer Vision)

#### Overview

The **AI/ML Developer** is responsible for designing, testing, and calibrating the offline face and smile detection pipeline for the Smile-Triggered Selfie Capture system. Using Python and OpenCV, this role validates real-time detection accuracy, minimizes false triggers, and ensures the vision logic can run smoothly on both web browsers and mobile devices without an internet connection. 

#### Key Responsibilities

* **Prototype & Tune:** Build a local Python/OpenCV prototype to test and calibrate face detection, lower-face ROI cropping, and smile thresholds under varied lighting and distances.
* **Stabilize Capture Logic:** Validate frame-hold and cooldown rules so selfies trigger reliably on intentional smiles rather than sudden movements or background noise.
* **Cross-Platform Alignment:** Ensure selected models and thresholds are compatible with client-side runtimes (OpenCV.js for Web and opencv_dart for Flutter).

#### Reference Documents

During development and tuning, this role works directly with and maintains: 

* **Detection Parameter & Threshold Spec Sheet** *(defines preprocessing rules, ROI ratios, scaleFactor, minNeighbors, and frame-trigger thresholds)*
* **AI/ML Detection Specification Document** *(defines the two-stage pipeline, state machine, and performance benchmarks)*

#### Final Deliverables

At completion, the AI/ML Developer delivers a **self-contained offline handoff package** to the Web and Flutter teams consisting of: 

1. **Two Verified Model Files (.xml):** haarcascade_frontalface_default.xml and haarcascade_smile.xml.
2. **Finalized Detection Parameter & Threshold Spec Sheet:** Locked numerical parameters and trigger rules ready to be plugged directly into the frontend codebases.
3. **Working Python Reference Script (.py):** A standalone runnable demo proving detection accuracy and serving as the baseline for QA testing.