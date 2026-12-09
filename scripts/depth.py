# Monocular depth with Depth Anything V2 (small, ONNX, CPU).
# Usage: python scripts/depth.py source/original.jpg prep/depth-raw.png
import sys, numpy as np, onnxruntime as ort
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
img = Image.open(src).convert("RGB")
W, H = img.size
# long side ~770px, both sides multiples of 14
s = 770 / max(W, H); w, h = round(W * s / 14) * 14, round(H * s / 14) * 14
x = np.asarray(img.resize((w, h), Image.BICUBIC), np.float32) / 255
x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
x = x.transpose(2, 0, 1)[None].astype(np.float32)
sess = ort.InferenceSession(".models/depth_anything_v2_vits_dynamic.onnx", providers=["CPUExecutionProvider"])
d = sess.run(None, {sess.get_inputs()[0].name: x})[0].squeeze()  # relative inverse depth: bigger = nearer
lo, hi = np.percentile(d, 1), np.percentile(d, 99.5)
d = np.clip((d - lo) / (hi - lo), 0, 1)
Image.fromarray((d * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC).save(dst)
print(dst, (W, H), "inference size", (w, h))
