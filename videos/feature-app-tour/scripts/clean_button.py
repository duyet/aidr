#!/usr/bin/env python3
"""Paint the AssistiveTouch button out of the plate, frame by frame.

  <venv with numpy + opencv-python-headless>/bin/python -I scripts/clean_button.py IN.mp4 OUT.mp4

The button is a glass disc (about 98 px radius at 1088,1412 in the 1206x2622 recording) whose tint and
size change over time, so it is not un-blended. Each frame's region is median-blurred (text strokes go,
card edges and colours stay), inpainted under the disc, and feathered back in over 12 px.
"""
import subprocess, sys
import cv2
import numpy as np

src, dst = sys.argv[1], sys.argv[2]
cx, cy, R = 1088, 1412, 98
cap = cv2.VideoCapture(src)
W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
fps = cap.get(cv2.CAP_PROP_FPS)
y0, y1, x0 = cy - R - 40, cy + R + 40, cx - R - 40
yy, xx = np.mgrid[y0:y1, x0:W]
d = np.hypot(xx - cx, yy - cy)
alpha = np.clip((R + 6 - d) / 12.0, 0, 1)[..., None].astype(np.float32)
mask = (d <= R + 4).astype(np.uint8) * 255
enc = subprocess.Popen(
    ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(fps),
     "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", "-g", "30", "-keyint_min", "30",
     "-movflags", "+faststart", dst],
    stdin=subprocess.PIPE,
)
n = 0
while True:
    ok, im = cap.read()
    if not ok:
        break
    reg = im[y0:y1, x0:W]
    fill = cv2.inpaint(cv2.medianBlur(reg, 21), mask, 7, cv2.INPAINT_TELEA).astype(np.float32)
    im[y0:y1, x0:W] = (reg * (1 - alpha) + fill * alpha).astype(np.uint8)
    enc.stdin.write(im.tobytes())
    n += 1
enc.stdin.close()
enc.wait()
print("cleaned", n, "frames")
