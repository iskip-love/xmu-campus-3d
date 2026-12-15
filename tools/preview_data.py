"""Draw generated scene data over cached satellite tiles for visual QA.

Usage:
  python -I tools/preview_data.py <z> <lon_min> <lat_min> <lon_max> <lat_max> <out.png>

Requires tiles cached in data/raw/esri by tools/check_imagery.py.
"""
import json
import math
import os
import re
import sys

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "data", "raw", "esri")
ORIGIN_LON = 118.305375
ORIGIN_LAT = 24.612723
SCALE = 6.65
M_LON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))
M_LAT = 110540.0


def load_data():
    src = open(os.path.join(ROOT, "js/data.js"), encoding="utf-8").read()
    body = src[src.index("{"):src.rindex(";")]
    body = re.sub(r'(?m)^(\s*)([a-zA-Z_]+):', r'\1"\2":', body)
    data = json.loads(body)
    nfp = json.loads(open(os.path.join(ROOT, "js/named_footprints.js"), encoding="utf-8").read().split("=", 1)[1].strip().rstrip(";"))
    fp = json.loads(open(os.path.join(ROOT, "js/footprints.js"), encoding="utf-8").read().split("=", 1)[1].strip().rstrip(";"))
    return data, nfp, fp


def scene_to_lonlat(x, z):
    return (ORIGIN_LON + x * SCALE / M_LON, ORIGIN_LAT - z * SCALE / M_LAT)


def lonlat_to_pixel(lon, lat, z):
    n = 256 * (2 ** z)
    x = (lon + 180.0) / 360.0 * n
    lat_rad = math.radians(lat)
    y = (1.0 - math.log(math.tan(lat_rad) + 1.0 / math.cos(lat_rad)) / math.pi) / 2.0 * n
    return x, y


def main():
    z = int(sys.argv[1])
    lon0, lat0, lon1, lat1 = map(float, sys.argv[2:6])
    out = sys.argv[6]
    x0, y0 = lonlat_to_pixel(lon0, lat1, z)
    x1, y1 = lonlat_to_pixel(lon1, lat0, z)
    tx0, ty0 = int(x0 // 256), int(y0 // 256)
    tx1, ty1 = int(x1 // 256), int(y1 // 256)
    img = Image.new("RGB", ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256))
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            path = os.path.join(CACHE, "%d_%d_%d.jpg" % (z, tx, ty))
            try:
                tile = Image.open(path).convert("RGB")
            except Exception:
                tile = Image.new("RGB", (256, 256), (60, 20, 20))
            img.paste(tile, ((tx - tx0) * 256, (ty - ty0) * 256))
    img = img.crop((int(x0 - tx0 * 256), int(y0 - ty0 * 256), int(x1 - tx0 * 256), int(y1 - ty0 * 256)))

    data, nfp, fp = load_data()
    draw = ImageDraw.Draw(img, "RGBA")

    def p2px(x, zc):
        lon, lat = scene_to_lonlat(x, zc)
        px, py = lonlat_to_pixel(lon, lat, z)
        return (px - x0, py - y0)

    def draw_poly(poly, outline, fill=None, width=2):
        pts = [p2px(p[0], p[1]) for p in poly]
        if len(pts) < 2:
            return
        if fill:
            draw.polygon(pts, fill=fill)
        draw.line(pts + [pts[0]], fill=outline, width=width)

    for l in data["lakes"]:
        if l.get("name") == "芙蓉湖":
            draw_poly(l["poly"], (90, 170, 255, 230), (60, 140, 255, 70), 2)
        else:
            draw_poly(l["poly"], (120, 190, 255, 180), (80, 150, 255, 40), 1)
    for c in data.get("courts", []):
        draw_poly(c["poly"], (120, 255, 150, 160), (60, 200, 120, 60), 1)
    for f in data["fields"]:
        if f.get("poly"):
            draw_poly(f["poly"], (255, 160, 80, 230), (220, 100, 60, 90), 2)
            if f.get("inner"):
                draw_poly(f["inner"], (160, 255, 140, 200), None, 1)
    for r in data["roads"]:
        cls = r.get("cls", "road")
        col = {"road": (255, 220, 60, 210), "service": (255, 180, 60, 150),
               "cycle": (80, 255, 200, 170), "path": (150, 240, 255, 140)}.get(cls, (255, 255, 255, 150))
        pts = [p2px(p[0], p[1]) for p in r["pts"]]
        draw.line(pts, fill=col, width=max(1, int(round(r.get("w", 1) * (2 ** (z - 17))))))
    for g in fp:
        draw_poly(g["poly"], (255, 255, 255, 180), None, 1)
    for v in nfp.values():
        draw_poly(v["poly"], (255, 40, 40, 235), None, 2)
    img.save(out)
    print("saved", out, img.size)


if __name__ == "__main__":
    main()
