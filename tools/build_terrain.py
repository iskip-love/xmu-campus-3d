"""Build a low-poly campus terrain height field from real DEM tiles.

Usage:
  python tools/build_terrain.py

Reads:
  data/raw/elevation/terrarium_14_*.png   Mapzen/AWS Terrain Tiles (Terrarium PNG)
  js/data.js, js/named_footprints.js, js/footprints.js   generated map data

Writes:
  js/terrain.js   window.TERRAIN = { x0, z0, step, cols, rows, h: [...] }

Terrain heights are in scene units (1 unit = 6.65 m). Real elevations from the
DEM are shifted above a low campus datum and lightly exaggerated, then flattened
around buildings / roads / lakes / sports grounds so the flat holographic map
layers still sit correctly. Missing DEM tiles are downloaded automatically from
the public Terrain Tiles bucket (no API key required).

Requires Pillow and numpy (used only by this build helper, not at runtime).
"""
import json
import math
import os
import re
import urllib.request

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "js")
DEM_DIR = os.path.join(ROOT, "data", "raw", "elevation")

ORIGIN_LON = 118.305375
ORIGIN_LAT = 24.612723
SCALE = 6.65
M_LON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))
M_LAT = 110540.0

Z = 15
# Grid covers a wider area than the 700x600 ground plane so hills frame the map.
X0, X1 = -296.0, 224.0
Z0, Z1 = -200.0, 220.0
STEP = 4.0

E_BASE_M = 10.0      # low campus datum (south campus is ~8-10 m)
VEX = 0.8            # vertical exaggeration relative to true scale
BUILDING_BUFFER = 5.0    # scene units (~33 m) flattened around buildings
ROAD_BUFFER = 3.5
WATER_BUFFER = 4.0
MASK_MPP = 1.5       # mask image resolution: scene units per pixel


def lonlat_to_px(lon, lat, z=Z):
    n = 256 * (2 ** z)
    x = (lon + 180.0) / 360.0 * n
    lr = math.radians(lat)
    y = (1.0 - math.log(math.tan(lr) + 1.0 / math.cos(lr)) / math.pi) / 2.0 * n
    return x, y


def scene_to_lonlat(x, zc):
    return ORIGIN_LON + x * SCALE / M_LON, ORIGIN_LAT - zc * SCALE / M_LAT


def load_dem():
    from concurrent.futures import ThreadPoolExecutor

    lon_min, lat_max = scene_to_lonlat(X0, Z0)
    lon_max, lat_min = scene_to_lonlat(X1, Z1)
    px0, py0 = lonlat_to_px(lon_min, lat_max)
    px1, py1 = lonlat_to_px(lon_max, lat_min)
    tx0, ty0 = int(px0 // 256), int(py0 // 256)
    tx1, ty1 = int(px1 // 256), int(py1 // 256)
    os.makedirs(DEM_DIR, exist_ok=True)
    width = (tx1 - tx0 + 1) * 256
    height = (ty1 - ty0 + 1) * 256

    def fetch_one(args):
        tx, ty = args
        path = os.path.join(DEM_DIR, "terrarium_%d_%d_%d.png" % (Z, tx, ty))
        if os.path.exists(path) and os.path.getsize(path) > 500:
            return
        url = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png" % (Z, tx, ty)
        req = urllib.request.Request(url, headers={"User-Agent": "xmu-campus-3d-course-project/1.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = resp.read()
        with open(path, "wb") as fh:
            fh.write(data)

    tiles = [(tx, ty) for ty in range(ty0, ty1 + 1) for tx in range(tx0, tx1 + 1)]
    with ThreadPoolExecutor(max_workers=16) as pool:
        list(pool.map(fetch_one, tiles))

    mosaic = Image.new("RGB", (width, height))
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            path = os.path.join(DEM_DIR, "terrarium_%d_%d_%d.png" % (Z, tx, ty))
            tile = Image.open(path).convert("RGB")
            mosaic.paste(tile, ((tx - tx0) * 256, (ty - ty0) * 256))
    arr = np.asarray(mosaic).astype(np.float32)
    elev = arr[:, :, 0] * 256.0 + arr[:, :, 1] + arr[:, :, 2] / 256.0 - 32768.0
    return elev, tx0 * 256, ty0 * 256


def sample_elev(elev, ox, oy, x, zc):
    lon, lat = scene_to_lonlat(x, zc)
    px, py = lonlat_to_px(lon, lat)
    fx = px - ox
    fy = py - oy
    ix = int(math.floor(fx))
    iy = int(math.floor(fy))
    tx = fx - ix
    ty = fy - iy
    h, w = elev.shape
    ix = max(0, min(w - 2, ix))
    iy = max(0, min(h - 2, iy))
    a = elev[iy, ix]
    b = elev[iy, ix + 1]
    c = elev[iy + 1, ix]
    d = elev[iy + 1, ix + 1]
    return float((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty)


def load_json_assign(path, varname):
    src = open(path, encoding="utf-8").read()
    return json.loads(src.split("=", 1)[1].strip().rstrip(";"))


def load_campus():
    src = open(os.path.join(OUT, "data.js"), encoding="utf-8").read()
    body = src[src.index("{"):src.rindex(";")]
    body = re.sub(r'(?m)^(\s*)([a-zA-Z_]+):', r'\1"\2":', body)
    data = json.loads(body)
    nfp = load_json_assign(os.path.join(OUT, "named_footprints.js"), "NAMED_FOOTPRINTS")
    fp = load_json_assign(os.path.join(OUT, "footprints.js"), "FOOTPRINTS")
    return data, nfp, fp


def build_flat_mask(data, nfp, fp):
    w = int(round((X1 - X0) / MASK_MPP))
    h = int(round((Z1 - Z0) / MASK_MPP))
    img = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(img)

    def p2px(x, zc):
        return ((x - X0) / MASK_MPP, (zc - Z0) / MASK_MPP)

    def poly_pts(poly):
        return [p2px(p[0], p[1]) for p in poly]

    def draw_poly(poly, buffer_units):
        if len(poly) < 3:
            return
        pts = poly_pts(poly)
        draw.polygon(pts, fill=255)
        lw = max(1, int(round(2 * buffer_units / MASK_MPP)))
        draw.line(pts + [pts[0]], fill=255, width=lw, joint="curve")

    for v in nfp.values():
        if v.get("poly"):
            draw_poly(v["poly"], BUILDING_BUFFER)
            for hole in v.get("holes", []):
                pass
    for g in fp:
        if g.get("poly"):
            draw_poly(g["poly"], BUILDING_BUFFER)
    for l in data.get("lakes", []):
        if l.get("poly"):
            draw_poly(l["poly"], WATER_BUFFER)
    for f in data.get("fields", []):
        if f.get("poly"):
            draw_poly(f["poly"], WATER_BUFFER)
    for c in data.get("courts", []):
        if c.get("poly"):
            draw_poly(c["poly"], 1.5)

    for r in data.get("roads", []):
        pts = [p2px(p[0], p[1]) for p in r.get("pts", [])]
        if len(pts) < 2:
            continue
        lw = max(1, int(round((r.get("w", 1.0) + 2 * ROAD_BUFFER) / MASK_MPP)))
        draw.line(pts, fill=255, width=lw, joint="curve")

    img = img.filter(ImageFilter.GaussianBlur(radius=3.2))
    arr = np.asarray(img).astype(np.float32) / 255.0
    return arr


def build_forest_mask(data):
    w = int(round((X1 - X0) / MASK_MPP))
    h = int(round((Z1 - Z0) / MASK_MPP))
    img = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(img)
    for g in data.get("greens", []):
        if g.get("kind") not in ("forest", "garden", "grass", "orchard"):
            continue
        poly = g.get("poly") or []
        if len(poly) < 3:
            continue
        pts = [((p[0] - X0) / MASK_MPP, (p[1] - Z0) / MASK_MPP) for p in poly]
        draw.polygon(pts, fill=255)
    img = img.filter(ImageFilter.GaussianBlur(radius=2.2))
    return np.asarray(img).astype(np.float32) / 255.0


def sample_mask(mask, x, zc):
    fx = (x - X0) / MASK_MPP
    fz = (zc - Z0) / MASK_MPP
    h, w = mask.shape
    ix = int(math.floor(fx))
    iz = int(math.floor(fz))
    tx = fx - ix
    tz = fz - iz
    ix = max(0, min(w - 2, ix))
    iz = max(0, min(h - 2, iz))
    a = mask[iz, ix]
    b = mask[iz, ix + 1]
    c = mask[iz + 1, ix]
    d = mask[iz + 1, ix + 1]
    return float((a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz)


def main():
    elev, ox, oy = load_dem()
    data, nfp, fp = load_campus()
    mask = build_flat_mask(data, nfp, fp)
    forest_mask = build_forest_mask(data)

    cols = int(round((X1 - X0) / STEP)) + 1
    rows = int(round((Z1 - Z0) / STEP)) + 1
    heights = []
    forest = []
    raw_max = 0.0
    max_h = 0.0

    for iz in range(rows):
        zc = Z0 + iz * STEP
        for ix in range(cols):
            x = X0 + ix * STEP
            e = sample_elev(elev, ox, oy, x, zc)
            raw = max(0.0, (e - E_BASE_M) * VEX / SCALE)
            raw_max = max(raw_max, raw)
            cov = sample_mask(mask, x, zc)
            flat = min(1.0, cov * 1.8)
            flat = flat * flat * (3 - 2 * flat)
            h = raw * (1.0 - flat)
            if h < 0.12:
                h = 0.0
            else:
                h -= 0.12
            max_h = max(max_h, h)
            heights.append(round(h, 2))
            fc = sample_mask(forest_mask, x, zc)
            forest.append(int(round(max(0.0, min(1.0, fc)) * 255)))

    out = {
        "x0": X0, "z0": Z0, "step": STEP, "cols": cols, "rows": rows,
        "h": heights, "f": forest,
    }
    with open(os.path.join(OUT, "terrain.js"), "w", encoding="utf-8") as fh:
        fh.write("window.TERRAIN = " + json.dumps(out, separators=(",", ":")) + ";\n")

    nonzero = sum(1 for v in heights if v > 0)
    print("terrain grid %dx%d = %d heights, non-zero %d (%.1f%%)" % (
        cols, rows, len(heights), nonzero, 100.0 * nonzero / len(heights)))
    print("forest coverage cells >50%%: %d" % sum(1 for v in forest if v > 128))
    print("raw max %.2f units, after flatten max %.2f units (%.1f m apparent)" % (
        raw_max, max_h, max_h * SCALE))
    print("wrote js/terrain.js")


if __name__ == "__main__":
    main()
