"""Stitch Esri World Imagery tiles for visual verification of campus data.

Usage:
  python -I tools/check_imagery.py mosaic <z> <lon_min> <lat_min> <lon_max> <lat_max> <out.png>
  python -I tools/check_imagery.py overlay <z> <lon_min> <lat_min> <lon_max> <lat_max> <out.png> [layers...]

Tiles are cached under data/raw/esri/ (not committed). Esri World Imagery is
used only as a reference image to check alignment; it is not redistributed.
"""
import json
import math
import os
import sys
import time
import urllib.request

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "data", "raw", "esri")
URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"


def lonlat_to_pixel(lon, lat, z):
    n = 256 * (2 ** z)
    x = (lon + 180.0) / 360.0 * n
    lat_rad = math.radians(lat)
    y = (1.0 - math.log(math.tan(lat_rad) + 1.0 / math.cos(lat_rad)) / math.pi) / 2.0 * n
    return x, y


def fetch_tile(z, x, y):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, "%d_%d_%d.jpg" % (z, x, y))
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        return path
    req = urllib.request.Request(URL.format(z=z, x=x, y=y), headers={"User-Agent": "Mozilla/5.0"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = resp.read()
            with open(path, "wb") as fh:
                fh.write(data)
            time.sleep(0.05)
            return path
        except Exception as err:  # noqa: BLE001
            if attempt == 3:
                raise
            time.sleep(1.0 + attempt)
    return path


def build_mosaic(z, lon0, lat0, lon1, lat1):
    x0, y0 = lonlat_to_pixel(lon0, lat1, z)
    x1, y1 = lonlat_to_pixel(lon1, lat0, z)
    tx0, ty0 = int(x0 // 256), int(y0 // 256)
    tx1, ty1 = int(x1 // 256), int(y1 // 256)
    width = (tx1 - tx0 + 1) * 256
    height = (ty1 - ty0 + 1) * 256
    mosaic = Image.new("RGB", (width, height))
    total = (tx1 - tx0 + 1) * (ty1 - ty0 + 1)
    done = 0
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            path = fetch_tile(z, tx, ty)
            try:
                tile = Image.open(path).convert("RGB")
            except Exception:  # noqa: BLE001
                tile = Image.new("RGB", (256, 256), (40, 40, 40))
            mosaic.paste(tile, ((tx - tx0) * 256, (ty - ty0) * 256))
            done += 1
            if done % 25 == 0:
                print("tiles", done, "/", total, flush=True)
    meta = {"z": z, "tx0": tx0, "ty0": ty0, "x0": x0, "y0": y0}
    return mosaic, meta


def load_layers(which):
    layers = {}
    if "gps" in which:
        pass
    if "osm" in which:
        els = json.load(open(os.path.join(ROOT, "data/raw/osm/buildings.json"), encoding="utf-8"))["elements"]
        nodes = {e["id"]: (e["lon"], e["lat"]) for e in els if e["type"] == "node"}
        layers["osm_buildings"] = [
            ([nodes[i] for i in w["nodes"] if i in nodes], "#ff3b30")
            for w in els if w["type"] == "way"
        ]
    if "api" in which:
        bo = json.load(open(os.path.join(ROOT, "data/raw/bound.json"), encoding="utf-8"))["result"]
        info = {b["id"]: b for b in json.load(open(os.path.join(ROOT, "data/raw/list.json"), encoding="utf-8"))["result"] if b.get("campusId") == 377508}
        # build_official converts GCJ -> WGS; approximate inverse
        layers["api_buildings"] = []
        for it in bo:
            if it["id"] not in info or not it.get("bound", {}).get("points"):
                continue
            pts = [gcj_to_wgs(p["x"], p["y"]) for p in it["bound"]["points"]]
            layers["api_buildings"].append((pts, "#00e5ff"))
    if "water" in which:
        els = json.load(open(os.path.join(ROOT, "data/raw/osm/water.json"), encoding="utf-8"))["elements"]
        nodes = {e["id"]: (e["lon"], e["lat"]) for e in els if e["type"] == "node"}
        layers["osm_water"] = [
            ([nodes[i] for i in w["nodes"] if i in nodes], "#4f8cff")
            for w in els if w["type"] == "way" and w.get("tags", {}).get("natural") == "water"
        ]
    if "roads" in which:
        els = json.load(open(os.path.join(ROOT, "data/raw/osm/highways.json"), encoding="utf-8"))["elements"]
        nodes = {e["id"]: (e["lon"], e["lat"]) for e in els if e["type"] == "node"}
        layers["osm_roads"] = [
            ([nodes[i] for i in w["nodes"] if i in nodes], "#ffe14d")
            for w in els if w["type"] == "way"
        ]
    return layers


def _tf_lat(x, y):
    ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * math.sqrt(abs(x))
    ret += (20.0 * math.sin(6.0 * x * math.pi) + 20.0 * math.sin(2.0 * x * math.pi)) * 2.0 / 3.0
    ret += (20.0 * math.sin(y * math.pi) + 40.0 * math.sin(y / 3.0 * math.pi)) * 2.0 / 3.0
    ret += (160.0 * math.sin(y / 12.0 * math.pi) + 320 * math.sin(y * math.pi / 30.0)) * 2.0 / 3.0
    return ret


def _tf_lon(x, y):
    ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * math.sqrt(abs(x))
    ret += (20.0 * math.sin(6.0 * x * math.pi) + 20.0 * math.sin(2.0 * x * math.pi)) * 2.0 / 3.0
    ret += (20.0 * math.sin(x * math.pi) + 40.0 * math.sin(x / 3.0 * math.pi)) * 2.0 / 3.0
    ret += (150.0 * math.sin(x / 12.0 * math.pi) + 300.0 * math.sin(x / 30.0 * math.pi)) * 2.0 / 3.0
    return ret


def gcj_to_wgs(lon, lat):
    dlat = _tf_lat(lon - 105.0, lat - 35.0)
    dlon = _tf_lon(lon - 105.0, lat - 35.0)
    radlat = math.radians(lat)
    magic = math.sin(radlat)
    magic = 1 - 0.00669342162296594323 * magic * magic
    sqrtmagic = math.sqrt(magic)
    dlat = (dlat * 180.0) / ((6378245.0 * (1 - 0.00669342162296594323)) / (magic * sqrtmagic) * math.pi)
    dlon = (dlon * 180.0) / (6378245.0 / sqrtmagic * math.cos(radlat) * math.pi)
    return lon * 2 - (lon + dlon), lat * 2 - (lat + dlat)


def draw_layers(img, meta, layers):
    draw = ImageDraw.Draw(img, "RGBA")
    z, tx0, ty0, ox, oy = meta["z"], meta["tx0"], meta["ty0"], meta["x0"], meta["y0"]

    def to_px(pts):
        out = []
        for lon, lat in pts:
            px, py = lonlat_to_pixel(lon, lat, z)
            out.append((px - tx0 * 256, py - ty0 * 256))
        return out

    order = ["osm_water", "api_buildings", "osm_buildings", "osm_roads", "osm_water"]
    for name in order:
        if name not in layers:
            continue
        for pts, color in layers[name]:
            if len(pts) < 2:
                continue
            p = to_px(pts)
            if name == "osm_buildings":
                draw.line(p, fill=color + "cc", width=2)
            elif name == "api_buildings":
                draw.line(p, fill=color + "cc", width=2)
            elif name == "osm_water":
                if len(pts) >= 4:
                    draw.polygon(p, outline=color + "ee", fill=color + "33")
            else:
                draw.line(p, fill=color + "80", width=1)
    return img


def main():
    mode = sys.argv[1]
    z = int(sys.argv[2])
    lon0, lat0, lon1, lat1 = map(float, sys.argv[3:7])
    out = sys.argv[7]
    which = sys.argv[8:] or (["osm", "api", "water"] if mode == "overlay" else [])
    img, meta = build_mosaic(z, lon0, lat0, lon1, lat1)
    # crop to requested bbox
    x0, y0 = lonlat_to_pixel(lon0, lat1, z)
    x1, y1 = lonlat_to_pixel(lon1, lat0, z)
    crop = (int(x0 - meta["tx0"] * 256), int(y0 - meta["ty0"] * 256),
            int(x1 - meta["tx0"] * 256), int(y1 - meta["ty0"] * 256))
    img = img.crop(crop)
    meta["x0"] -= meta["tx0"] * 256 - crop[0]
    meta["y0"] -= meta["ty0"] * 256 - crop[1]
    meta["tx0"] = 0
    meta["ty0"] = 0
    # keep full-image coordinate conversion using ox/oy
    if which:
        layers = load_layers(which)
        draw = ImageDraw.Draw(img, "RGBA")

        def to_px(pts):
            res = []
            for lon, lat in pts:
                px, py = lonlat_to_pixel(lon, lat, z)
                res.append((px - x0, py - y0))
            return res

        for name in ["osm_water", "osm_roads", "api_buildings", "osm_buildings"]:
            if name not in layers:
                continue
            for pts, color in layers[name]:
                if len(pts) < 2:
                    continue
                p = to_px(pts)
                if name == "osm_water":
                    draw.polygon(p, outline=(79, 140, 255, 255), fill=(79, 140, 255, 60))
                elif name == "osm_roads":
                    draw.line(p, fill=(255, 225, 77, 150), width=2)
                elif name == "api_buildings":
                    draw.line(p, fill=(0, 229, 255, 255), width=2)
                else:
                    draw.line(p, fill=(255, 59, 48, 230), width=2)
    img.save(out)
    print("saved", out, img.size)


if __name__ == "__main__":
    main()
