"""Generate original art for the mta20 system: SVG glyphs, icons, ornaments and raster textures."""
import math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = sys.argv[1]
FONTS = sys.argv[2]  # folder with cinzel woff files
for d in ("glyphs", "icons", "ui", "tex"):
    os.makedirs(os.path.join(OUT, d), exist_ok=True)

SILVER = "#e2d6f5"
VIOLET = "#9b6ad6"

def svg(body, size=100, stroke=SILVER, sw=4, extra=""):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" fill="none" stroke="{stroke}" '
            f'stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round" {extra}>{body}</svg>')

def star(cx, cy, r1, r2, n, rot=-90):
    pts = []
    for i in range(n * 2):
        r = r1 if i % 2 == 0 else r2
        a = math.radians(rot + i * 180 / n)
        pts.append(f"{cx + r * math.cos(a):.1f},{cy + r * math.sin(a):.1f}")
    return " ".join(pts)

# ---------------- Sphere glyphs (original line art) ----------------
G = {
    "correspondence": '<circle cx="50" cy="50" r="38"/><circle cx="30" cy="50" r="10"/><circle cx="70" cy="50" r="10"/>'
                      '<path d="M40 50h20M50 12v14M50 74v14M12 50h8M80 50h8"/><path d="M45 17l5-5 5 5M45 83l5 5 5-5"/>',
    "entropy": '<path d="M50 50m0-4a4 4 0 1 1-4 4 9 9 0 0 1 9-9 14 14 0 0 1 14 14 20 20 0 0 1-20 20 26 26 0 0 1-26-26 32 32 0 0 1 32-32"/>'
               '<path d="M82 30l6-4M86 44l7 0M80 62l6 5" stroke-dasharray="3 5"/>',
    "forces": '<path d="M50 10L90 82H10Z"/><path d="M56 28L40 56h14l-8 22 18-30H50l6-20z" fill="' + SILVER + '" stroke-width="2"/>',
    "life": '<path d="M50 90V40"/><path d="M50 62c-14 0-24-8-26-20 12 0 22 6 26 16M50 52c12 0 22-8 24-20-12 0-21 6-24 16"/>'
            '<circle cx="50" cy="24" r="12"/><path d="M38 90h24"/>',
    "matter": '<path d="M50 12L84 30v40L50 88 16 70V30z"/><path d="M16 30l34 18 34-18M50 48v40"/>',
    "mind": '<path d="M10 50c12-18 26-26 40-26s28 8 40 26c-12 18-26 26-40 26S22 68 10 50z"/><circle cx="50" cy="50" r="12"/>'
            '<circle cx="50" cy="50" r="4" fill="' + SILVER + '"/><path d="M50 8v8M24 16l5 7M76 16l-5 7"/>',
    "prime": f'<circle cx="50" cy="50" r="40"/><polygon points="{star(50, 50, 34, 14, 8)}"/><circle cx="50" cy="50" r="6" fill="{SILVER}"/>',
    "spirit": '<path d="M62 14a36 36 0 1 0 0 72 28 28 0 1 1 0-72z"/><path d="M70 30c8 6 12 13 12 20s-4 14-12 20" stroke-dasharray="4 6"/>'
              '<circle cx="74" cy="22" r="3" fill="' + SILVER + '"/>',
    "time": '<path d="M26 10h48M26 90h48M30 10c0 22 40 26 40 40S30 68 30 90M70 10c0 22-40 26-40 40s40 18 40 40"/>'
            '<path d="M42 78h16l-8-10z" fill="' + SILVER + '" stroke-width="2"/>',
}
for k, body in G.items():
    open(os.path.join(OUT, "glyphs", f"{k}.svg"), "w").write(svg(body))

# ---------------- Type icons: glyph on a violet roundel ----------------
def roundel(inner):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
            f'<defs><radialGradient id="g" cx="50%" cy="40%" r="65%"><stop offset="0" stop-color="#5b2f8f"/><stop offset="1" stop-color="#1c0f2b"/></radialGradient></defs>'
            f'<circle cx="50" cy="50" r="47" fill="url(#g)" stroke="#c9b3ea" stroke-width="3"/>'
            f'<circle cx="50" cy="50" r="41" fill="none" stroke="#7a52ad" stroke-width="1.5" stroke-dasharray="2 3"/>'
            f'<g fill="none" stroke="{SILVER}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" transform="translate(20 20) scale(.6)">{inner}</g></svg>')

ICONS = {
    "mage": G["prime"],
    "mortal": '<circle cx="50" cy="30" r="14"/><path d="M22 88c0-20 12-34 28-34s28 14 28 34"/>',
    "spirit": '<path d="M50 12c-16 0-26 14-26 30 0 22 10 30 10 46l8-8 8 8 8-8 8 8c0-16 10-24 10-46 0-16-10-30-26-30z"/><circle cx="41" cy="40" r="4" fill="' + SILVER + '"/><circle cx="59" cy="40" r="4" fill="' + SILVER + '"/>',
    "ability": '<path d="M80 14C50 20 30 46 24 82l8-6c10-26 26-44 48-62z"/><path d="M24 82l-6 6"/>',
    "background": '<path d="M24 88V40l26-24 26 24v48zM40 88V64h20v24M24 40h52"/>',
    "merit": f'<polygon points="{star(50, 50, 38, 16, 5)}"/>',
    "flaw": '<path d="M50 12L86 76H14Z"/><path d="M50 36v20M50 66v2" stroke-width="6"/>',
    "rote": '<path d="M26 18h48v64H26z"/><path d="M26 18c-8 0-8 12 0 12M74 82c8 0 8-12 0-12"/><polygon points="' + star(50, 50, 16, 7, 5) + '" fill="' + SILVER + '" stroke-width="1"/>',
    "weapon": '<path d="M80 12L36 56l8 8 44-44zM30 50l20 20M24 70l6 6M18 76l6 6"/>',
    "armor": '<path d="M50 10l34 12v26c0 22-14 36-34 44-20-8-34-22-34-44V22z"/><path d="M50 22v58"/>',
    "wonder": '<path d="M30 20h40l16 20-36 48-36-48z"/><path d="M14 40h72M38 20l-6 20 18 48 18-48-6-20"/>',
    "sphere": '<circle cx="50" cy="50" r="36"/><ellipse cx="50" cy="50" rx="36" ry="12"/><ellipse cx="50" cy="50" rx="12" ry="36"/>',
    "power": '<path d="M50 88c-18 0-28-12-28-26 0-18 16-24 16-44 10 8 14 18 12 28 6-4 8-10 8-16 10 10 20 20 20 34 0 14-10 24-28 24z"/>',
    "gear": '<path d="M22 36h56l-6 50H28z"/><path d="M36 36v-8a14 14 0 0 1 28 0v8M22 50h56"/>',
}
for k, inner in ICONS.items():
    open(os.path.join(OUT, "icons", f"{k}.svg"), "w").write(roundel(inner))

# ---------------- Ornaments ----------------
corner = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="#c9b3ea" stroke-width="1.6" stroke-linecap="round">'
          '<path d="M2 62V14C2 7 7 2 14 2h48"/><path d="M8 62V18c0-6 4-10 10-10h44" stroke="#7a52ad"/>'
          '<path d="M14 14c10 0 14 4 14 12M14 14c0 10 4 14 12 14" stroke="#e2d6f5"/>'
          '<circle cx="14" cy="14" r="3.2" fill="#9b6ad6" stroke="#e2d6f5"/>'
          '<path d="M30 8c4 0 6 2 6 5M8 30c0 4 2 6 5 6" stroke="#9b6ad6"/></svg>')
open(os.path.join(OUT, "ui", "corner.svg"), "w").write(corner)
divider = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 24" fill="none" stroke="#9b6ad6" stroke-width="1.4" stroke-linecap="round">'
           '<path d="M4 12h150M246 12h150" stroke="#7a52ad"/><path d="M154 12c10-10 22-10 30 0-8 10-20 10-30 0zM246 12c-10-10-22-10-30 0 8 10 20 10 30 0z" stroke="#c9b3ea"/>'
           f'<polygon points="{star(200, 12, 9, 3.5, 4, -90)}" fill="#e2d6f5" stroke="none"/></svg>')
open(os.path.join(OUT, "ui", "divider.svg"), "w").write(divider)

# ---------------- Raster textures ----------------
rng = np.random.default_rng(20)

def periodic_noise(n, power=2.2, seed=0):
    r = np.random.default_rng(seed)
    f = np.fft.fftfreq(n)
    fx, fy = np.meshgrid(f, f)
    amp = 1.0 / np.maximum(np.hypot(fx, fy), 1.0 / n) ** power
    phase = np.exp(2j * np.pi * r.random((n, n)))
    img = np.real(np.fft.ifft2(amp * phase))
    img -= img.min(); img /= img.max()
    return img

def marble(n, seed):
    base = periodic_noise(n, 2.4, seed)
    warp = periodic_noise(n, 2.0, seed + 1)
    x = np.linspace(0, 1, n, endpoint=False)
    X, Y = np.meshgrid(x, x)
    veins = np.abs(np.sin(2 * np.pi * (2 * X + 1 * Y + 3.2 * warp)))  # periodic veining
    veins = 1 - np.power(veins, 0.18)
    return base, veins

def colorize(base, veins, dark, mid, vein, vein_strength=0.55):
    dark, mid, vein = (np.array(c, float) for c in (dark, mid, vein))
    t = base[..., None]
    col = dark * (1 - t) + mid * t
    v = (veins * vein_strength)[..., None]
    col = col * (1 - v) + vein * v
    return Image.fromarray(np.clip(col, 0, 255).astype(np.uint8))

n = 1024
b, v = marble(n, 3)
page = colorize(b, v, (14, 8, 22), (46, 24, 72), (128, 92, 170), 0.35)
grain = periodic_noise(n, 0.4, 9)
page = Image.blend(page, Image.fromarray((grain * 255).astype(np.uint8)).convert("RGB"), 0.04)
page.save(os.path.join(OUT, "tex", "page.webp"), quality=86)

b2, v2 = marble(512, 11)
panel = colorize(b2, v2, (24, 14, 36), (40, 24, 60), (98, 70, 140), 0.22)
panel.save(os.path.join(OUT, "tex", "panel.webp"), quality=86)

# Pale "vellum" for chat cards and item descriptions
b3, v3 = marble(512, 21)
vellum = colorize(b3, v3, (226, 216, 234), (243, 236, 246), (186, 160, 214), 0.18)
vellum.save(os.path.join(OUT, "tex", "vellum.webp"), quality=86)

# ---------------- Cover / setup background ----------------
W, H = 1920, 1080
xs = np.linspace(-1, 1, W)[None, :] * (W / H)
ys = np.linspace(-1, 1, H)[:, None]
r = np.hypot(xs, ys)
neb = periodic_noise(1024, 1.9, 33)
neb = np.array(Image.fromarray((neb * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)) / 255.0
glow = np.exp(-(r ** 2) * 1.6)
c0, c1, c2 = np.array([6, 3, 12.0]), np.array([58, 24, 96.0]), np.array([150, 100, 210.0])
t = np.clip(glow * 0.75 + neb * 0.45 - 0.2, 0, 1)[..., None]
img = c0 * (1 - t) + c1 * t
hot = np.clip(glow * neb * 1.6 - 0.55, 0, 1)[..., None]
img = img * (1 - hot) + c2 * hot
stars = rng.random((H, W)) > 0.9985
img[stars] = [235, 225, 250]
cover = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))
d = ImageDraw.Draw(cover, "RGBA")
cx, cy = W // 2, H // 2 - 20
for rad, col, w in ((330, (201, 179, 234, 150), 3), (318, (122, 82, 173, 140), 2), (210, (201, 179, 234, 90), 2)):
    d.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], outline=col, width=w)
for i in range(9):  # nine nodes for the nine Spheres
    a = math.radians(-90 + i * 40)
    x, y = cx + 324 * math.cos(a), cy + 324 * math.sin(a)
    d.ellipse([x - 18, y - 18, x + 18, y + 18], fill=(28, 14, 44, 255), outline=(226, 214, 245, 255), width=3)
    d.ellipse([x - 6, y - 6, x + 6, y + 6], fill=(155, 106, 214, 255))
pts = [(cx + 324 * math.cos(math.radians(-90 + i * 160)), cy + 324 * math.sin(math.radians(-90 + i * 160))) for i in range(10)]
d.line(pts, fill=(155, 106, 214, 110), width=2)
try:
    title = ImageFont.truetype(os.path.join(FONTS, "cinzel-decorative-latin-700-normal.woff"), 120)
    sub = ImageFont.truetype(os.path.join(FONTS, "cinzel-latin-400-normal.woff"), 38)
    for txt, fnt, y, fill in (("Mage", title, cy - 95, (240, 232, 252, 255)), ("THE ASCENSION · M20", sub, cy + 55, (201, 179, 234, 255))):
        tw = d.textlength(txt, font=fnt)
        d.text((cx - tw / 2 + 3, y + 3), txt, font=fnt, fill=(0, 0, 0, 160))
        d.text((cx - tw / 2, y), txt, font=fnt, fill=fill)
except Exception as e:
    print("font render skipped:", e)
cover.save(os.path.join(OUT, "tex", "cover.webp"), quality=88)
print("art done")
