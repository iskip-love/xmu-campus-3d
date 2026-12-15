"""Fetch raw map data used to build the campus scene.

Usage:
  python tools/fetch_data.py

Writes:
  data/raw/osm/*.json   OpenStreetMap extracts via Overpass API (WGS-84)
                        buildings, highways, water, leisure, landuse
  data/raw/list.json    XMU campus map API building list (GCJ-02, reference)
  data/raw/bound.json   XMU campus map API building outlines (GCJ-02, reference)

OSM is the geometry source for the scene; the XMU API files are kept for
provenance and display-name lookup. No authentication is needed.
"""
import json
import os
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
OSM = os.path.join(RAW, "osm")

XMU_BASE = "https://map.xmu.edu.cn/openmap/mapi"
XMU_ENDPOINTS = {
    "list.json": "/bd/v1/list?pageSize=1000",
    "bound.json": "/bd/v1/bound",
}

OVERPASS_MIRRORS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

BBOX = "(24.592,118.280,24.628,118.335)"
OSM_QUERIES = {
    "buildings.json": f'[out:json][timeout:40];(way["building"]{BBOX} relation["building"]{BBOX});out body;>;out skel qt;',
    "highways.json": f'[out:json][timeout:40];way["highway"]{BBOX} out body;>;out skel qt;',
    "water.json": f'[out:json][timeout:40];(way["natural"="water"]{BBOX} way["waterway"]{BBOX});out body;>;out skel qt;',
    "leisure.json": f'[out:json][timeout:40];(way["leisure"]{BBOX} relation["leisure"]{BBOX});out body;>;out skel qt;',
    "landuse.json": f'[out:json][timeout:40];(way["landuse"]{BBOX} relation["landuse"]{BBOX});out body;>;out skel qt;',
    "vegetation.json": (
        f'[out:json][timeout:40];('
        f'way["natural"~"wood|scrub|grassland|heath|tree_row"]{BBOX} '
        f'relation["natural"~"wood|scrub|grassland|heath"]{BBOX} '
        f'way["landuse"~"forest|grass|meadow|orchard|village_green|recreation_ground|flowerbed"]{BBOX} '
        f'relation["landuse"~"forest|grass|meadow|orchard|village_green|recreation_ground|flowerbed"]{BBOX}'
        f');out body;>;out skel qt;'
    ),
}


def _get(url, data=None, timeout=60):
    headers = {"User-Agent": "xmu-campus-3d-course-project/1.0", "Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    req = urllib.request.Request(url, data=data, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return response.read()


def fetch_xmu():
    os.makedirs(RAW, exist_ok=True)
    for name, path in XMU_ENDPOINTS.items():
        try:
            data = _get(XMU_BASE + path)
            json.loads(data)
            with open(os.path.join(RAW, name), "wb") as fh:
                fh.write(data)
            print(name, len(data), "bytes")
        except Exception as err:  # noqa: BLE001
            print("skip", name, err)


def fetch_osm():
    os.makedirs(OSM, exist_ok=True)
    for name, query in OSM_QUERIES.items():
        body = urllib.parse.urlencode({"data": query}).encode("utf-8")
        last_err = None
        for attempt in range(4):
            for base in OVERPASS_MIRRORS:
                try:
                    data = _get(base, data=body, timeout=90)
                    parsed = json.loads(data)
                    if not isinstance(parsed.get("elements"), list):
                        raise ValueError("unexpected Overpass response")
                    with open(os.path.join(OSM, name), "wb") as fh:
                        fh.write(data)
                    print(name, len(data), "bytes", "(mirror %s)" % base.split("/")[2])
                    last_err = None
                    break
                except Exception as err:  # noqa: BLE001
                    last_err = err
            if last_err is None:
                break
            time.sleep(2 + attempt * 2)
        if last_err is not None:
            print("FAILED", name, last_err)


def main():
    fetch_xmu()
    fetch_osm()


if __name__ == "__main__":
    main()
