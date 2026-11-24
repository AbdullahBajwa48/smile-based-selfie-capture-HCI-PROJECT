## Role Description

You have to build the mobile selfie camera app and run the AI/ML team’s .xml models directly on the device using opencv_dart with zero internet dependency. Designed around mobile ergonomics and usability principles, this role implements sensor orientation handling, haptic and visual shutter feedback, thumb-friendly controls, and local photo gallery saving/sharing. The final deliverable is an installable mobile build (APK/IPA) mirroring the exact detection spec.






## 3. Flutter App Developer (Flutter + `opencv_dart`)

1. **Set up Flutter project & packages:** Create a new Flutter project, add the `camera`, `opencv_dart`, `gal` (for saving to gallery), and `vibration` packages in `pubspec.yaml`, and place both `.xml` files in `assets/models/`.
2. **Initialize front camera stream:** Request camera permissions, open the front selfie camera (`ResolutionPreset.medium` or `high`), and display the live preview on screen.
3. **Set up offline frame processing:** Copy the `.xml` assets to local device storage on app launch, load them into `CascadeClassifier` via `opencv_dart`, and store all Spec Sheet numbers in a single `detection_config.dart` file.
4. **Fix rotation & run detection:** Rotate incoming camera frames to upright portrait orientation, resize to `480px` width, convert to grayscale + `equalizeHist`, detect the face, crop the lower 50% mouth ROI, and check for a smile.
5. **Build mobile usability UX:** Show the live progress ring and status banner at the top, trigger phone vibration + screen flash when a selfie snaps, place thumb-friendly buttons (`Manual Capture`, `Flip Camera`, `Auto-Smile Toggle`) at the bottom, and save clean photos straight to the phone's gallery with an instant Retake/Share preview.
6. **Sync final numbers:** Update `detection_config.dart` with the AI/ML developer's finalized Spec Sheet numbers and build the test APK/IPA.



## Deadline for all the 6 tasks is December 4, 2026 , 23:59.