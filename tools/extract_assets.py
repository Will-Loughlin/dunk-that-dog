"""Cut the hand-drawn art out of the photos and save game sprites.

Run from the repo root:  python tools/extract_assets.py

Every sprite gets the SAME shared scale (S) so the pen line keeps one weight
across the whole game. The block sheet was photographed separately from a bit
further away (its pen line measures ~1.21x thinner), so it gets that one
correction first, then the shared scale.

Each drawing becomes a paper cut-out: ink on off-white paper, cut out with a
ragged "scissors" edge, plus a soft shadow image used at runtime.
"""
import json
import os

import cv2
import numpy as np
from PIL import Image

SRC = "tools/source/"
OUT = "assets/sprites/"
DEBUG = ".scratch/"

S = 0.5                 # one shared scale for every sprite
BLOCK_MATCH = 1.21      # block sheet pen width -> other sheet pen width
# Later drawings were photographed closer up, so their pen line is wider in pixels.
# Pen width = ink area / skeleton length (see measure_pen). Each gets matched to the
# dog/wizard sheet (9.75 px) once, then the same shared scale S.
PEN_REF = 9.75

INK = np.array([40, 36, 33], np.float32)
PAPER = np.array([252, 249, 242], np.float32)


def darkness(rgb):
    """0 = paper, 1 = black. Removes uneven lighting from the photo."""
    g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    bg = cv2.dilate(g, np.ones((61, 61), np.uint8))
    bg = cv2.GaussianBlur(bg, (0, 0), 30)
    return np.clip((bg - g) / np.maximum(bg, 1), 0, 1)


def ink_alpha(d, peak):
    a = np.clip((d / peak - 0.16) / (0.62 - 0.16), 0, 1)
    return a * a * (3 - 2 * a)


def disk(r):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def remove_specks(binary, min_area, keep_mask=None):
    n, lab, stats, _ = cv2.connectedComponentsWithStats(binary.astype(np.uint8), 8)
    out = np.zeros_like(binary, bool)
    for i in range(1, n):
        comp = lab == i
        if stats[i, cv2.CC_STAT_AREA] >= min_area or (keep_mask is not None and (comp & keep_mask).any()):
            out |= comp
    return out


def solid_shape(binary, close_r=6, seal=()):
    """Ink plus everything it encloses (flood fill from outside).
    seal: extra invisible lines ((x0, y0), (x1, y1)) that close an open drawing."""
    h, w = binary.shape
    pad = 4
    barrier = cv2.dilate(binary.astype(np.uint8), disk(close_r))
    for (a, b) in seal:
        cv2.line(barrier, tuple(map(int, a)), tuple(map(int, b)), 1, 2 * close_r + 3)
    big = np.zeros((h + 2 * pad, w + 2 * pad), np.uint8)
    big[pad:-pad, pad:-pad] = barrier
    ff = big.copy()
    mask = np.zeros((h + 2 * pad + 2, w + 2 * pad + 2), np.uint8)
    cv2.floodFill(ff, mask, (0, 0), 2)
    shape = (ff != 2)[pad:-pad, pad:-pad].astype(np.uint8)
    shape = cv2.erode(shape, disk(close_r))
    return (shape > 0) | binary


def scissor_cut(shape, margin, seed):
    """Dilate then trace with straight-ish segments, like cutting with scissors."""
    rng = np.random.default_rng(seed)
    m = cv2.dilate(shape.astype(np.uint8), disk(margin))
    contours, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    out = np.zeros_like(m)
    for c in contours:
        if cv2.contourArea(c) < 400:
            continue
        eps = 0.9 * margin
        poly = cv2.approxPolyDP(c, eps, True).reshape(-1, 2).astype(np.float32)
        # nudge each scissor corner a little outward/inward
        poly += rng.normal(0, margin * 0.12, poly.shape)
        cv2.fillPoly(out, [np.round(poly).astype(np.int32)], 1)
    # never cut into the drawing itself
    out = out.astype(bool) | cv2.dilate(shape.astype(np.uint8), disk(max(2, margin // 3))).astype(bool)
    return out


def compose(alpha_ink, cut, extra_ink=None):
    """RGBA: paper where cut, ink on top. extra_ink is drawn without paper."""
    h, w = alpha_ink.shape
    a_ink = alpha_ink * cut
    if extra_ink is not None:
        a_ink = np.maximum(a_ink, extra_ink)
    paper_a = cut.astype(np.float32)
    out_a = np.maximum(paper_a, a_ink)
    # colour: ink over paper (or over nothing)
    rgb = np.where(paper_a[..., None] > 0,
                   PAPER * (1 - a_ink[..., None]) + INK * a_ink[..., None],
                   INK[None, None, :] * np.ones((h, w, 1), np.float32))
    rgba = np.dstack([rgb, out_a * 255]).clip(0, 255).astype(np.uint8)
    return rgba


def crop_to_alpha(rgba, pad):
    ys, xs = np.nonzero(rgba[..., 3] > 0)
    x0, x1 = max(xs.min() - pad, 0), min(xs.max() + pad + 1, rgba.shape[1])
    y0, y1 = max(ys.min() - pad, 0), min(ys.max() + pad + 1, rgba.shape[0])
    return x0, y0, x1, y1


def resize_rgba(rgba, scale):
    """Premultiplied resize so edges don't get dark/light fringes."""
    h, w = rgba.shape[:2]
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    f = rgba.astype(np.float32) / 255
    pre = np.dstack([f[..., :3] * f[..., 3:4], f[..., 3:4]])
    r = cv2.resize(pre, (nw, nh), interpolation=cv2.INTER_AREA)
    a = r[..., 3:4]
    rgb = np.where(a > 1e-4, r[..., :3] / np.maximum(a, 1e-4), 0)
    return (np.dstack([rgb, a]) * 255).clip(0, 255).astype(np.uint8)


def shadow_from(rgba_scaled, blur):
    a = rgba_scaled[..., 3].astype(np.float32) / 255
    pad = int(blur * 3)
    a = np.pad(a, pad)
    a = cv2.GaussianBlur(a, (0, 0), blur)
    sh = np.zeros(a.shape + (4,), np.uint8)
    sh[..., 0:3] = (60, 45, 30)
    sh[..., 3] = (a * 255).clip(0, 255).astype(np.uint8)
    return sh, pad


meta = {"scale": S, "blockMatch": BLOCK_MATCH, "sprites": {}}


def save_sprite(name, rgba_full, scale, seed_pad=24, extra=None):
    """rgba_full is native-res; returns scale-space offset of the crop."""
    x0, y0, x1, y1 = crop_to_alpha(rgba_full, seed_pad)
    crop = rgba_full[y0:y1, x0:x1]
    small = resize_rgba(crop, scale)
    Image.fromarray(small).save(OUT + name + ".png", optimize=True)
    sh, pad = shadow_from(small, blur=4)
    # shadows are soft: store at half res
    sh_small = cv2.resize(sh, (max(1, sh.shape[1] // 2), max(1, sh.shape[0] // 2)), interpolation=cv2.INTER_AREA)
    Image.fromarray(sh_small).save(OUT + name + "_shadow.png", optimize=True)
    m = {"w": small.shape[1], "h": small.shape[0], "shadowPad": pad}
    if extra:
        m.update(extra)
    meta["sprites"][name] = m
    return x0, y0, scale


os.makedirs(OUT, exist_ok=True)
os.makedirs(DEBUG, exist_ok=True)


def load(name):
    return np.asarray(Image.open(SRC + name + ".jpg").convert("RGB"))


# ---------------------------------------------------------------- dog
rgb = load("dog")
d = darkness(rgb)
binary = d > 0.2
peak = np.percentile(d[binary], 90)
binary = remove_specks(d / peak > 0.35, 10)
a = ink_alpha(d, peak)
shape = solid_shape(binary, close_r=7)
cut = scissor_cut(shape, 14, 1)
rgba = compose(a, cut)
x0, y0, sc = save_sprite("dog", rgba, S)
ys, xs = np.nonzero(binary)
# body circle: centred on the drawing (tail excluded), resting on the bum line
body_cx = (xs.min() + 505) / 2
bum = ys.max()
r_body = 215
head_cy = 300
meta["sprites"]["dog"].update({
    "body": {"x": (body_cx - x0) * sc, "y": (bum - r_body - y0) * sc, "r": r_body * sc},
    "head": {"x": (body_cx - x0) * sc, "y": (head_cy - y0) * sc, "r": 140 * sc},
})
print("dog", meta["sprites"]["dog"])

# ---------------------------------------------------------------- title
rgb = load("title")
d = darkness(rgb)
binary = d > 0.2
peak = np.percentile(d[binary], 90)
binary = remove_specks(d / peak > 0.35, 30)
a = ink_alpha(d, peak)
shape = solid_shape(binary, close_r=5)
cut = scissor_cut(shape, 14, 2)
rgba = compose(a, cut)
save_sprite("title", rgba, S)
print("title", meta["sprites"]["title"])

# ---------------------------------------------------------------- wizard + cauldron + steam
rgb = load("wizard")
H, W = rgb.shape[:2]
d = darkness(rgb)
binary = d > 0.2
peak = np.percentile(d[binary], 90)
binary = d / peak > 0.35

# rim ellipse of the cauldron (native px), measured off the photo
RIM = {"cx": 567.0, "cy": 676.0, "a": 358.0, "b": 63.0}
yy, xx = np.mgrid[0:H, 0:W]
ell = ((xx - RIM["cx"]) / RIM["a"]) ** 2 + ((yy - RIM["cy"]) / RIM["b"]) ** 2
inside_shrunk = ((xx - RIM["cx"]) / (RIM["a"] - 16)) ** 2 + ((yy - RIM["cy"]) / (RIM["b"] - 14)) ** 2 < 1
# region above the rim where the steam lives
poly = [(170, 0), (1010, 0), (1010, 210), (845, 300), (805, 560), (935, 640)]
for t in np.linspace(0, np.pi, 40):  # top arc, right -> left, lifted off the rim line
    px = RIM["cx"] + (RIM["a"] + 4) * np.cos(t)
    py = RIM["cy"] - (RIM["b"] + 13) * np.sin(t)
    poly.append((px, py))
poly += [(170, 660)]
above = np.zeros((H, W), np.uint8)
cv2.fillPoly(above, [np.round(np.array(poly)).astype(np.int32)], 1)
steam_region = above.astype(bool) | inside_shrunk

steam_bin = binary & steam_region
steam_bin = remove_specks(steam_bin, 30)
body_bin = binary & ~steam_region
body_bin = remove_specks(body_bin, 60)

a = ink_alpha(d, peak)
steam_a = a * cv2.dilate(steam_bin.astype(np.uint8), disk(3)).astype(bool)
body_a = a * cv2.dilate(body_bin.astype(np.uint8), disk(3)).astype(bool) * ~steam_region

shape = solid_shape(body_bin, close_r=7)
cut = scissor_cut(shape, 14, 3)
rgba_body = compose(body_a, cut)
x0, y0, sc = save_sprite("wizard", rgba_body, S)

# steam: ink only (no paper), saved in the same frame as the wizard so they line up
rgba_steam = compose(np.zeros_like(steam_a), np.zeros_like(cut), extra_ink=steam_a)
wz = meta["sprites"]["wizard"]
ys, xs = np.nonzero(rgba_steam[..., 3] > 8)
fx0, fy0, fx1, fy1 = xs.min() - 10, ys.min() - 10, xs.max() + 11, ys.max() + 11
# align the steam crop to the same scaled pixel grid as the wizard crop
fx0 = x0 + int(np.floor((fx0 - x0) * sc)) / sc
fy0 = y0 + int(np.floor((fy0 - y0) * sc)) / sc
fx0, fy0 = int(round(fx0)), int(round(fy0))
steam_small = resize_rgba(rgba_steam[fy0:fy1, fx0:fx1], sc)
Image.fromarray(steam_small).save(OUT + "steam.png", optimize=True)
meta["sprites"]["steam"] = {"w": steam_small.shape[1], "h": steam_small.shape[0],
                            "x": round((fx0 - x0) * sc, 2), "y": round((fy0 - y0) * sc, 2)}

ground = 1515  # drawn ground line under the robe
# cauldron body below the neck as a convex polygon (native px): neck line + belly ellipse
BELLY = (545, 1090, 455, 350)
body_poly = [(250, 762), (905, 762)]
for deg in range(-40, 221, 20):
    t = np.radians(deg)
    body_poly.append((BELLY[0] + BELLY[2] * np.cos(t), BELLY[1] + BELLY[3] * np.sin(t)))
wz.update({
    "rim": {"cx": (RIM["cx"] - x0) * sc, "cy": (RIM["cy"] - y0) * sc, "a": RIM["a"] * sc, "b": RIM["b"] * sc},
    "lipR": 16 * sc * 2,
    "body": [[round((px - x0) * sc, 1), round((py - y0) * sc, 1)] for px, py in body_poly],
    "ground": (ground - y0) * sc,
})
print("wizard", wz)

# debug overlay of rim fit
dbg = rgb.copy()
cv2.ellipse(dbg, (int(RIM["cx"]), int(RIM["cy"])), (int(RIM["a"]), int(RIM["b"])), 0, 0, 360, (255, 0, 0), 2)
cv2.polylines(dbg, [np.round(np.array(poly)).astype(np.int32)], True, (0, 160, 0), 2)
cv2.polylines(dbg, [np.round(np.array(body_poly)).astype(np.int32)], True, (0, 0, 255), 2)
cv2.line(dbg, (0, ground), (W, ground), (255, 0, 255), 2)
Image.fromarray(dbg).resize((W // 2, H // 2)).save(DEBUG + "wizard_debug.png")

# ---------------------------------------------------------------- building blocks
rgb = load("blocks")
d = darkness(rgb)
binary = d > 0.2
peak = np.percentile(d[binary], 90)
PADB = 120  # some strips sit near the photo edge: pad so crops never clamp
d = np.pad(d, PADB)
binary = d / peak > 0.35
STRIPS = {  # outer frame bbox (native px) from connected components
    "A": (141, 176, 1826, 404),
    "B": (2269, 232, 772, 350),
    "C": (156, 620, 800, 332),
    "D": (1157, 664, 842, 336),
    "E": (2251, 712, 1525, 431),
}
bs = S * BLOCK_MATCH


def frame_component(binary_img):
    n, lab, stats, _ = cv2.connectedComponentsWithStats(binary_img.astype(np.uint8), 8)
    big = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
    return lab == big


def top_edge(frame):
    cols = np.nonzero(frame.any(0))[0]
    c0, c1 = cols.min(), cols.max()
    span = c1 - c0
    xs = np.arange(c0 + int(span * 0.1), c1 - int(span * 0.1))
    ys = np.array([np.argmax(frame[:, x]) for x in xs])
    return xs, ys


for i, (k, (bx, by, bw, bh)) in enumerate(STRIPS.items()):
    m = 60
    bx, by = bx + PADB, by + PADB
    X0, Y0, X1, Y1 = bx - m, by - m, bx + bw + m, by + bh + m
    sub_d = d[Y0:Y1, X0:X1]
    sub_bin = binary[Y0:Y1, X0:X1].copy()
    inner = np.zeros_like(sub_bin)
    inner[m:-m, m:-m] = True
    sub_bin = remove_specks(sub_bin & inner, 30)
    # the photo is a little crooked: level each strip by its top edge (rotation keeps pen width)
    xs, ys = top_edge(frame_component(sub_bin))
    slope = np.polyfit(xs, ys, 1)[0]
    ang = np.degrees(np.arctan(slope))
    hh, ww = sub_d.shape
    R = cv2.getRotationMatrix2D((ww / 2, hh / 2), ang, 1.0)
    sub_d = cv2.warpAffine(sub_d, R, (ww, hh), flags=cv2.INTER_CUBIC, borderValue=0)
    mask_rot = cv2.warpAffine(cv2.dilate(sub_bin.astype(np.uint8), disk(3)) * 255, R, (ww, hh), flags=cv2.INTER_LINEAR) > 127
    sub_bin = (sub_d / peak > 0.35) & mask_rot
    sub_bin = remove_specks(sub_bin, 30)
    sub_a = ink_alpha(sub_d, peak) * cv2.dilate(sub_bin.astype(np.uint8), disk(3)).astype(bool)
    shape = solid_shape(sub_bin, close_r=6)
    cut = scissor_cut(shape, round(14 / BLOCK_MATCH), 10 + i)
    rgba = compose(sub_a, cut)
    cx0, cy0, sc = save_sprite("block" + k, rgba, bs)
    # collision: the outer edge of the frame as a rectangle with chamfered corners
    fr = frame_component(sub_bin)
    rows = np.nonzero(fr.any(1))[0]
    cols = np.nonzero(fr.any(0))[0]
    r0, r1, c0, c1 = rows.min(), rows.max(), cols.min(), cols.max()
    mc = slice(c0 + (c1 - c0) // 10, c1 - (c1 - c0) // 10)
    mr = slice(r0 + (r1 - r0) // 5, r1 - (r1 - r0) // 5)
    top = np.median(np.argmax(fr[:, mc], 0))
    bot = np.median(fr.shape[0] - 1 - np.argmax(fr[::-1, mc], 0))
    left = np.median(np.argmax(fr[mr, :], 1))
    right = np.median(fr.shape[1] - 1 - np.argmax(fr[mr, ::-1], 1))
    ch = 14  # chamfer (native px) so the dog slides off corners smoothly
    rect = [(left + ch, top), (right - ch, top), (right, top + ch), (right, bot - ch),
            (right - ch, bot), (left + ch, bot), (left, bot - ch), (left, top + ch)]
    hull = [((px - cx0) * sc, (py - cy0) * sc) for px, py in rect]
    meta["sprites"]["block" + k]["hull"] = [[round(x, 1), round(y, 1)] for x, y in hull]
    print("block" + k, "levelled %.2f deg" % ang, meta["sprites"]["block" + k]["w"], meta["sprites"]["block" + k]["h"],
          "hull %.0f x %.0f" % ((right - left) * sc, (bot - top) * sc))


# ---------------------------------------------------------------- fist, ghoul, impact
def measure_pen(binary):
    from skimage.morphology import skeletonize
    return binary.sum() / max(1, skeletonize(binary).sum())


def ink_of(name, min_area=60):
    rgb = load(name)
    d = darkness(rgb)
    peak = np.percentile(d[d > 0.2], 90)
    binary = remove_specks(d / peak > 0.35, min_area)
    return rgb, d, peak, binary


def cutout(name, binary, d, peak, close_r=7, seal=(), seed=0, blob=0):
    """Paper cut-out at native res. blob > 0 also wraps small loose marks (sparkles) in paper."""
    a = ink_alpha(d, peak) * cv2.dilate(binary.astype(np.uint8), disk(3)).astype(bool)
    shape = solid_shape(binary, close_r=close_r, seal=seal)
    if blob:
        shape = shape | cv2.morphologyEx(cv2.dilate(binary.astype(np.uint8), disk(8)), cv2.MORPH_CLOSE, disk(blob)).astype(bool)
    pen = measure_pen(binary)
    match = PEN_REF / pen
    cut = scissor_cut(shape, round(14 * 1.0), seed)
    return compose(a, cut), match, pen


# The fist punches down out of a ceiling. Its arm is open at the top: seal it for the paper.
rgb, d, peak, binary = ink_of("fist")
ys, xs = np.nonzero(binary)
arm = binary[: binary.shape[0] // 6]
ay, ax = np.nonzero(arm)
lt = (ax[ax < binary.shape[1] / 2].mean(), ay[ax < binary.shape[1] / 2].min())
rt = (ax[ax > binary.shape[1] / 2].mean(), ay[ax > binary.shape[1] / 2].min())
rgba, match, pen = cutout("fist", binary, d, peak, seal=[(lt, rt)], seed=21)
sc = S * match
x0, y0, _ = save_sprite("fist", rgba, sc)
low = ys.max()
kx = xs[ys > low - 160]
meta["sprites"]["fist"].update({
    "match": round(match, 3),
    "tip": {"x": round(((kx.min() + kx.max()) / 2 - x0) * sc, 1), "y": round((low - y0) * sc, 1)},
    "half": round((kx.max() - kx.min()) / 2 * sc, 1),         # half the knuckle width
    "armTop": round((min(lt[1], rt[1]) - y0) * sc, 1),
})
print("fist pen %.1f match %.3f" % (pen, match), meta["sprites"]["fist"])

# The ghoul looms in from the paper's edge, swinging about the bottom of its drips.
rgb, d, peak, binary = ink_of("ghoul", min_area=30)
n, lab, st, _ = cv2.connectedComponentsWithStats(binary.astype(np.uint8), 8)
main = lab == 1 + np.argmax(st[1:, cv2.CC_STAT_AREA])
rgba, match, pen = cutout("ghoul", binary, d, peak, close_r=7, seed=22, blob=60)
sc = S * match
x0, y0, _ = save_sprite("ghoul", rgba, sc)
my, mx = np.nonzero(main)
bot = my.max()
drips = mx[my > bot - 260]
hy, hx = my[mx == mx.min()], mx.min()
meta["sprites"]["ghoul"].update({
    "match": round(match, 3),
    "pivot": {"x": round(((drips.min() + drips.max()) / 2 - x0) * sc, 1), "y": round((bot - y0) * sc, 1)},
    "hand": {"x": round((hx - x0) * sc, 1), "y": round((hy.mean() - y0) * sc, 1)},
})
print("ghoul pen %.1f match %.3f" % (pen, match), meta["sprites"]["ghoul"])

# The impact burst: open at the top, where the punch comes in. Close the two little gaps.
rgb, d, peak, binary = ink_of("impact")
rgba, match, pen = cutout("impact", binary, d, peak, close_r=34, seed=23)
sc = S * match
x0, y0, _ = save_sprite("impact", rgba, sc)
ys, xs = np.nonzero(binary)
meta["sprites"]["impact"].update({
    "match": round(match, 3),
    "centre": {"x": round(((xs.min() + xs.max()) / 2 - x0) * sc, 1), "y": round((ys.min() + (ys.max() - ys.min()) * 0.5 - y0) * sc, 1)},
})
print("impact pen %.1f match %.3f" % (pen, match), meta["sprites"]["impact"])

# The patroller hops up and down a ledge. Drawn facing left, sitting on its feet.
rgb, d, peak, binary = ink_of("patrol", min_area=30)
rgba, match, pen = cutout("patrol", binary, d, peak, close_r=7, seed=24)
sc = S * match
x0, y0, _ = save_sprite("patrol", rgba, sc)
ys, xs = np.nonzero(binary)
sy, sx = np.nonzero(solid_shape(binary, close_r=7))
bot = ys.max()
feet = xs[ys > bot - 80]
meta["sprites"]["patrol"].update({
    "match": round(match, 3),
    "feet": {"x": round(((feet.min() + feet.max()) / 2 - x0) * sc, 1), "y": round((bot - y0) * sc, 1)},
    # a forgiving round hit area: the size of its filled shape, a bit smaller, about its middle
    "body": {"x": round((sx.mean() - x0) * sc, 1), "y": round((sy.mean() - y0) * sc, 1),
             "r": round(float(np.sqrt(len(sx) / np.pi)) * sc * 0.82, 1)},
    "top": round((ys.min() - y0) * sc, 1),
})
print("patrol pen %.1f match %.3f" % (pen, match), meta["sprites"]["patrol"])

with open("assets/sprites.json", "w") as f:
    json.dump(meta, f, indent=1)
print("done")
