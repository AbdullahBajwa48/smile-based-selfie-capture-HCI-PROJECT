# Detection Spec Sheet vFinal

Locked by AI/ML (bcsf24m010 Hamza) after webcam tests. Web and Flutter should copy these constants.

## Haar cascade pipeline (Web + Flutter)

| Constant | Final value |
|----------|-------------|
| Face `scaleFactor` | **1.1** |
| Face `minNeighbors` | **5** |
| Face `minSize` | **(80, 80)** |
| Smile `scaleFactor` | **1.8** |
| Smile `minNeighbors` | **28** |
| Smile `minSize` | **(32, 16)** |
| Lighting | grayscale + `equalizeHist` |
| Mouth ROI | **bottom 50%** of the face rectangle |
| Frame-hold | **6** consecutive smiling frames |
| Cooldown | **3.0** seconds |
| Saved image | clean frame, **no** detection boxes |

`minNeighbors` for smile was raised from the v1.0 value of 22 to **28** because 22 still fired on talking and grimaces. If real smiles are missed on a phone, drop smile `minNeighbors` to 24, not below 20.

## Python reference (this repo folder `bcsf24m010-Hamza`)

Haar still cannot tell a grin from an open mouth. The Python demo therefore uses YuNet + MobileFaceNet:

| Constant | Final value |
|----------|-------------|
| Happy probability | **≥ 0.58** |
| Surprised probability | **< 0.20** |
| Mouth width / face width | **≥ 0.26** |
| Hold | **10** frames |
| Cooldown | **3.0** seconds |

Models: `haarcascade_frontalface_default.xml`, `haarcascade_smile.xml` (required handoff), plus ONNX files used only by the Python script.
