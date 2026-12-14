"""Fetch raw building data from the XMU campus map API.

Usage:
  python tools/fetch_data.py

Writes data/raw/list.json and data/raw/bound.json. No authentication needed.
The API returns GCJ-02 coordinates; build_official.py converts them to
WGS-84 before projecting.
"""
import json
import os
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
BASE = "https://map.xmu.edu.cn/openmap/mapi"
ENDPOINTS = {
    "list.json": "/bd/v1/list?pageSize=1000",
    "bound.json": "/bd/v1/bound",
}


def fetch(path):
    url = BASE + path
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=60) as response:
        data = response.read()
    json.loads(data)  # fail fast if the API returned an error page
    return data


def main():
    os.makedirs(RAW, exist_ok=True)
    for name, path in ENDPOINTS.items():
        data = fetch(path)
        with open(os.path.join(RAW, name), "wb") as fh:
            fh.write(data)
        print(name, len(data), "bytes")


if __name__ == "__main__":
    main()
