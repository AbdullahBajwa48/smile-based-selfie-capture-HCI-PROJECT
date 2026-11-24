## Role Description


You have to build the browser-based camera interface (HTML/CSS/JS) and integrates the AI/ML team’s .xml models locally via OpenCV.js so selfie capture works 100% offline. Following core usability principles, you have to design a real-time visual status feedback (progress ring, lighting cues), manual shutter/toggle controls, instant undo/delete options, and a clean download gallery. The final deliverable is a responsive, offline-ready web application running the finalized detection parameters.




## 2. Frontend Developer (HTML/CSS/JS + OpenCV.js)

1. **Set up project & local server:** Create a folder with `index.html`, `style.css`, `app.js`, and a `/models/` folder containing the two `.xml` files and `opencv.js`. Run it via VS Code Live Server (`localhost`) so webcam permissions work.
2. **Open live webcam stream:** Use `navigator.mediaDevices.getUserMedia()` to stream the front camera onto a mirrored `<canvas>`, keeping a hidden raw `<video>` element to snap clean photos without UI overlays.
3. **Load OpenCV.js & `.xml` models:** Wait for `cv.onRuntimeInitialized`, load both `.xml` files into OpenCV’s virtual file system (`FS_createDataFile`), and put all Spec Sheet thresholds as constants at the top of `app.js`.
4. **Connect detection loop:** On each frame, run the exact Spec Sheet steps (`resize to 480px` → `grayscale` → `equalizeHist` → `face box` → `lower-half mouth crop` → `smile check`) and delete all `cv.Mat` objects at the end of every frame to prevent memory leaks.
5. **Build usability UI & triggers:** Connect the smile counter to a circular progress ring, show clear status pills (`"Center face"`, `"Hold smile..."`, `"Captured!"`), play a shutter flash/sound on capture, and add manual shutter, auto-toggle, undo/delete, and download buttons.
6. **Sync final numbers:** Update the constant numbers at the top of `app.js` once the AI/ML developer hands over the finalized Spec Sheet.



## Deadline for all the 6 tasks is December 4, 2026 , 23:59.