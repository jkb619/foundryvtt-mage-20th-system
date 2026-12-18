"""Draw the Mage cursor set: ornate gold arrow and star-tipped wand, black outline, with pressed variants.
Drawn at 4x and downsampled to 32x32 PNG (crisp, with soft alpha edges)."""
import math, os, sys
from PIL import Image, ImageDraw, ImageFilter

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
S, K = 32, 4                     # final size, supersample factor
N = S * K

GOLD = [(255, 240, 170), (245, 205, 90), (214, 160, 40), (150, 98, 20)]   # light -> dark
GOLD_DOWN = [(235, 210, 130), (215, 170, 60), (180, 125, 25), (120, 75, 15)]


def gradient(size, stops, angle=135):
    """Linear gradient image across the square at the given angle (degrees)."""
    w = h = size
    im = Image.new("RGBA", (w, h))
    px = im.load()
    a = math.radians(angle)
    dx, dy = math.cos(a), math.sin(a)
    proj = [x * dx + y * dy for x in (0, w) for y in (0, h)]
    lo, hi = min(proj), max(proj)
    for y in range(h):
        for x in range(w):
            t = ((x * dx + y * dy) - lo) / (hi - lo)
            f = t * (len(stops) - 1)
            i = min(int(f), len(stops) - 2)
            u = f - i
            c = tuple(int(stops[i][j] * (1 - u) + stops[i + 1][j] * u) for j in range(3))
            px[x, y] = c + (255,)
    return im


def fill_poly(base, pts, stops, outline_w):
    """Gold-gradient polygon with a black outline."""
    mask = Image.new("L", (N, N), 0)
    ImageDraw.Draw(mask).polygon(pts, fill=255)
    outline = Image.new("L", (N, N), 0)
    ImageDraw.Draw(outline).polygon(pts, fill=255, outline=255, width=outline_w * 2)
    outline = outline.filter(ImageFilter.MaxFilter(outline_w * 2 + 1))
    black = Image.new("RGBA", (N, N), (0, 0, 0, 255))
    base.paste(black, (0, 0), outline)
    base.paste(gradient(N, stops), (0, 0), mask)
    return mask


def star(cx, cy, r1, r2, n=4, rot=-90):
    pts = []
    for i in range(n * 2):
        r = r1 if i % 2 == 0 else r2
        a = math.radians(rot + i * 180 / n)
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def arrow(stops, pressed=False):
    im = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    off = K * 1 if pressed else 0
    # Classic arrow, a little slimmer, tip at (2,2) in final pixels.
    P = [(2, 2), (2, 24), (7.5, 19), (11.5, 28), (15.5, 26.3), (11.6, 17.6), (19, 17.6)]
    pts = [((x * K) + off, (y * K) + off) for x, y in P]
    fill_poly(im, pts, stops, outline_w=K * 1)
    d = ImageDraw.Draw(im)
    # Engraved highlight along the left edge and an inner bevel line.
    d.line([((2.9 * K) + off, (4.5 * K) + off), ((2.9 * K) + off, (21.5 * K) + off)], fill=(255, 250, 215, 220), width=int(K * 0.7))
    d.line([((4.2 * K) + off, (6.5 * K) + off), ((14.8 * K) + off, (16.6 * K) + off)], fill=(120, 75, 15, 170), width=int(K * 0.5))
    # Violet gem set in the body.
    gx, gy = 6.2 * K + off, 13.2 * K + off
    gem = [(gx, gy - 2.3 * K), (gx + 1.7 * K, gy), (gx, gy + 2.3 * K), (gx - 1.7 * K, gy)]
    d.polygon(gem, fill=(155, 106, 214, 255), outline=(20, 8, 30, 255), width=int(K * 0.6))
    d.polygon([(gx, gy - 1.6 * K), (gx + 0.8 * K, gy - 0.2 * K), (gx, gy)], fill=(225, 205, 255, 255))
    # Filigree curl at the tail.
    cx, cy = 12.2 * K + off, 27.0 * K + off
    d.arc([cx - 3.2 * K, cy - 2.6 * K, cx + 0.4 * K, cy + 1.0 * K], 200, 470, fill=(0, 0, 0, 255), width=int(K * 1.6))
    d.arc([cx - 3.2 * K, cy - 2.6 * K, cx + 0.4 * K, cy + 1.0 * K], 200, 470, fill=stops[1] + (255,), width=int(K * 0.8))
    return im


def wand(stops, pressed=False):
    im = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Shaft from lower right to the star at top left; star centre is the hotspot (6,6).
    sx, sy, ex, ey = 9.5, 9.5, 27.5, 27.5
    w = 3.0
    ang = math.atan2(ey - sy, ex - sx)
    nx, ny = -math.sin(ang) * w / 2, math.cos(ang) * w / 2
    shaft = [((sx + nx) * K, (sy + ny) * K), ((ex + nx) * K, (ey + ny) * K), ((ex - nx) * K, (ey - ny) * K), ((sx - nx) * K, (sy - ny) * K)]
    fill_poly(im, shaft, [(60, 30, 90), (95, 55, 140), (50, 22, 75), (30, 12, 45)], outline_w=K)   # dark violet wood
    # Gold bands and pommel.
    for t in (0.18, 0.80):
        bx, by = sx + (ex - sx) * t, sy + (ey - sy) * t
        band = [((bx + nx * 1.25 - 0.9 * math.cos(ang)) * K, (by + ny * 1.25 - 0.9 * math.sin(ang)) * K),
                ((bx + nx * 1.25 + 0.9 * math.cos(ang)) * K, (by + ny * 1.25 + 0.9 * math.sin(ang)) * K),
                ((bx - nx * 1.25 + 0.9 * math.cos(ang)) * K, (by - ny * 1.25 + 0.9 * math.sin(ang)) * K),
                ((bx - nx * 1.25 - 0.9 * math.cos(ang)) * K, (by - ny * 1.25 - 0.9 * math.sin(ang)) * K)]
        d.polygon(band, fill=stops[1] + (255,), outline=(0, 0, 0, 255), width=int(K * 0.6))
    d.ellipse([(ex - 1.9) * K, (ey - 1.9) * K, (ex + 1.9) * K, (ey + 1.9) * K], fill=stops[1] + (255,), outline=(0, 0, 0, 255), width=int(K * 0.8))
    # Star tip: glow, black-outlined gold star, white core.
    cx, cy = 6 * K, 6 * K
    glow = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    gr = (6.8 if pressed else 5.4) * K
    ImageDraw.Draw(glow).ellipse([cx - gr, cy - gr, cx + gr, cy + gr], fill=(255, 225, 120, 150 if pressed else 105))
    im.alpha_composite(glow.filter(ImageFilter.GaussianBlur(K * 1.6)))
    big, small = (6.2 if pressed else 5.4) * K, 1.6 * K
    fill_poly(im, star(cx, cy, big, small, 4, -90), stops, outline_w=K)
    d = ImageDraw.Draw(im)
    d.polygon(star(cx, cy, big * 0.55, small * 0.5, 4, -45), fill=(255, 245, 200, 230))
    d.ellipse([cx - 0.9 * K, cy - 0.9 * K, cx + 0.9 * K, cy + 0.9 * K], fill=(255, 255, 255, 255))
    # Two tiny sparkles.
    for (x, y, r) in ((11.5, 3.0, 1.2), (3.0, 11.8, 1.0)):
        d.polygon(star(x * K, y * K, r * K * 1.6, r * K * 0.45, 4, -90), fill=(255, 240, 170, 230))
    return im


def save(im, name):
    im.resize((S, S), Image.LANCZOS).save(os.path.join(OUT, f"{name}.png"))
    im.resize((S * 2, S * 2), Image.LANCZOS).save(os.path.join(OUT, f"{name}@2x.png"))


save(arrow(GOLD), "arrow")
save(arrow(GOLD_DOWN, pressed=True), "arrow-down")
# The wand is no longer used (the arrow is shown over clickable things too).
# save(wand(GOLD), "wand")
# save(wand(GOLD_DOWN, pressed=True), "wand-down")

# Preview sheet on light and dark backgrounds, enlarged.
sheet = Image.new("RGBA", (S * 4 * 4 + 50, S * 4 * 2 + 30), (0, 0, 0, 0))
for row, bg in enumerate([(240, 236, 228), (26, 14, 40)]):
    for col, name in enumerate(["arrow", "arrow-down", "wand", "wand-down"]):
        tile = Image.new("RGBA", (S * 4, S * 4), bg + (255,))
        cur = Image.open(os.path.join(OUT, f"{name}.png")).resize((S * 4, S * 4), Image.NEAREST)
        tile.alpha_composite(cur)
        sheet.paste(tile, (10 + col * (S * 4 + 10), 10 + row * (S * 4 + 10)))
sheet.save(os.path.join(OUT, "..", "cursor_preview.png"))
print("cursors written")
