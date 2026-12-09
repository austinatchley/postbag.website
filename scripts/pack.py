# Build the two web assets for <splat-portrait>:
#   public/splat/<name>-photo.webp  colour (long side 1200px)
#   public/splat/<name>-depth.png   R = depth (255 = nearest), G = people mask (feathered),
#                                   B = background depth with the people removed
#   public/splat/<name>-bg.webp     the photo with the people painted out (shown through
#                                   the gaps that open behind them as the view tilts)
# Prints the photo's aspect ratio and a suggested `pivot` (the people's depth).
# Usage: python scripts/pack.py <name> photo.jpg prep/depth-raw.png [mask.png ...]
import sys, json, cv2, numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as nd
name, photo, depth, *masks = sys.argv[1:]
img = Image.open(photo).convert("RGB")
s = 1200 / max(img.size); W, H = round(img.width * s), round(img.height * s)
img.resize((W, H), Image.LANCZOS).save(f"public/splat/{name}-photo.webp", quality=84)
d = np.asarray(Image.open(depth).convert("L").resize((W, H), Image.BICUBIC), np.float32) / 255
m = np.zeros((H, W), bool)
for p in masks:
    m |= np.asarray(Image.open(p).convert("L").resize((W, H))) > 127
if m.any():
    # Spend the depth range on the people: anything nearer than them (a stage
    # floor, say) is flattened into a foreground layer.
    lo, hi = np.percentile(d, 1), min(1.0, np.percentile(d[m], 99) + 0.12)
    d = np.clip((d - lo) / (hi - lo), 0, 1)
    # Sharpen depth at the silhouettes so no dots hang in mid-air between a
    # person and the background: just outside the people, push depth back.
    bg = nd.grey_erosion(d, size=17)
    band = nd.binary_dilation(m, iterations=14) & ~m
    d = np.where(band, bg, d)
d = nd.gaussian_filter(d, 1.0)
# Background layer: paint the people out of the colour and the depth.
hw, hh = W // 2, H // 2
hole = nd.binary_dilation(m, iterations=max(4, W // 120))
hole_h = (np.asarray(Image.fromarray((hole * 255).astype(np.uint8)).resize((hw, hh))) > 0).astype(np.uint8) * 255
small = cv2.cvtColor(np.asarray(img.resize((hw, hh), Image.LANCZOS)), cv2.COLOR_RGB2BGR)
bgc = cv2.inpaint(small, hole_h, 12, cv2.INPAINT_TELEA)
bgc = cv2.GaussianBlur(bgc, (0, 0), 2)
Image.fromarray(cv2.cvtColor(bgc, cv2.COLOR_BGR2RGB)).save(f"public/splat/{name}-bg.webp", quality=70)
d8 = (np.clip(np.asarray(Image.fromarray(d).resize((hw, hh), Image.BILINEAR)), 0, 1) * 255).astype(np.uint8)
bgd = cv2.inpaint(d8, hole_h, 12, cv2.INPAINT_TELEA) if m.any() else d8
feather = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2)))
# depth is smooth, so half resolution is plenty
r = np.asarray(Image.fromarray((np.clip(d, 0, 1) * 255).astype(np.uint8)).resize((hw, hh), Image.BILINEAR))
g = np.asarray(Image.fromarray(feather).resize((hw, hh), Image.BILINEAR))
Image.fromarray(np.stack([r, g, bgd], -1)).save(f"public/splat/{name}-depth.png", optimize=True)
pivot = float(np.percentile(d[m], 30)) if m.any() else 0.6
print(json.dumps({"name": name, "w": W, "h": H, "pivot": round(pivot, 2)}))
