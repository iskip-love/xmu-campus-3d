"""Generate campus scene data from the official XMU campus map API.

Data flow:
  data/raw/list.json   /bd/v1/list   -> names + GCJ-02 coordinates
  data/raw/bound.json  /bd/v1/bound  -> GCJ-02 footprint polygons
        -> GCJ-02 to WGS-84 -> local metric projection -> js/*.js

The scene uses 1 unit = 6.65 m horizontally. Heights are stored in meters
and divided by SCALE in scene.js, so proportions stay consistent.
"""
import csv
import json
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
OUT = os.path.join(ROOT, "js")
SCALE = 6.65  # meters per scene unit (horizontal)

bd = json.load(open(os.path.join(RAW, "list.json"), encoding="utf-8"))
bo = json.load(open(os.path.join(RAW, "bound.json"), encoding="utf-8"))

info = {b["id"]: b for b in bd["result"] if b.get("campusId") == 377508}


# ---------------------------------------------------------------- coordinates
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
    """Approximate reverse of the GCJ-02 offset (metre-level)."""
    if not (73.66 < lon < 135.05 and 3.86 < lat < 53.55):
        return lon, lat
    dlat = _tf_lat(lon - 105.0, lat - 35.0)
    dlon = _tf_lon(lon - 105.0, lat - 35.0)
    radlat = math.radians(lat)
    magic = math.sin(radlat)
    magic = 1 - 0.00669342162296594323 * magic * magic
    sqrtmagic = math.sqrt(magic)
    dlat = (dlat * 180.0) / ((6378245.0 * (1 - 0.00669342162296594323)) / (magic * sqrtmagic) * math.pi)
    dlon = (dlon * 180.0) / (6378245.0 / sqrtmagic * math.cos(radlat) * math.pi)
    return lon * 2 - (lon + dlon), lat * 2 - (lat + dlat)


polys_gcj = {}
for it in bo["result"]:
    if it["id"] in info and it.get("bound", {}).get("points"):
        polys_gcj[it["id"]] = [(p["x"], p["y"]) for p in it["bound"]["points"]]

polys_wgs = {bid: [gcj_to_wgs(lon, lat) for lon, lat in pts] for bid, pts in polys_gcj.items()}
locs_wgs = {bid: gcj_to_wgs(b["location"]["x"], b["location"]["y"]) for bid, b in info.items()}

all_lon = [p[0] for pts in polys_wgs.values() for p in pts]
all_lat = [p[1] for pts in polys_wgs.values() for p in pts]
lon0 = (min(all_lon) + max(all_lon)) / 2
lat0 = (min(all_lat) + max(all_lat)) / 2
m_lon = 111320 * math.cos(math.radians(lat0))
m_lat = 110540
print("origin", round(lon0, 6), round(lat0, 6))
print("xiang'an buildings", len(info), "polygons", len(polys_wgs))


def proj(lon, lat):
    return (
        round((lon - lon0) * m_lon / SCALE, 1),
        round(-(lat - lat0) * m_lat / SCALE, 1),
    )


def proj_gcj(lon, lat):
    return proj(*gcj_to_wgs(lon, lat))


def poly_scene(bid):
    return [list(proj(lon, lat)) for lon, lat in polys_wgs[bid]]


def centroid(poly):
    return [
        round(sum(p[0] for p in poly) / len(poly), 1),
        round(sum(p[1] for p in poly) / len(poly), 1),
    ]


def area(poly):
    a = 0.0
    for i in range(len(poly)):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % len(poly)]
        a += x1 * z2 - x2 * z1
    return abs(a) / 2


byname = {}
for bid in polys_wgs:
    byname.setdefault(info[bid]["name"], []).append(bid)

# optional height table; edit data/heights.csv to correct individual buildings
HEIGHTS_CSV = os.path.join(ROOT, "data", "heights.csv")
height_override = {}
if os.path.exists(HEIGHTS_CSV):
    with open(HEIGHTS_CSV, encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            try:
                height_override[row["id"]] = float(row["height_m"])
            except (KeyError, ValueError):
                pass

# ---------------------------------------------------------------- labelled set
# slug, official name, display name, category, color, height(m), description
LABELS = [
    ("library", "德旺图书馆", "德旺图书馆", "图书馆", "#c0392b", 26, "校园学习中心，藏书、自习和借阅服务集中在这里。"),
    ("wenxuan", "文宣楼", "文宣楼", "教学楼", "#c8a97e", 20, "主楼群中的公共教学楼。"),
    ("kunluan", "坤銮楼（国际学院/海外教育学院）", "坤銮楼（二号楼）", "教学楼", "#c8a97e", 20, "公共教学楼，国际学院/海外教育学院所在地。"),
    ("xuewu", "学武楼", "学武楼（一号楼）", "教学楼", "#c8a97e", 20, "公共教学楼，主要授课楼之一。"),
    ("environment", "金泉楼（环境与生态学院）", "环境与生态学院（金泉楼）", "学院楼", "#d8cdb9", 24, "环境与生态学院教学科研楼。"),
    ("energy", "能源学院", "能源学院（和木楼）", "学院楼", "#d8cdb9", 24, "能源学院教学科研楼。"),
    ("ocean", "希平楼（海洋与地球学院）", "海洋与地球学院（希平楼）", "学院楼", "#d8cdb9", 24, "海洋与地球学院教学科研楼。"),
    ("electronics", "南存钿楼（电子科学与技术学院）", "电子科学与技术学院（南存钿楼）", "学院楼", "#d8cdb9", 24, "电子科学与技术学院教学科研楼。"),
    ("aerospace", "航空航天学院", "航空航天学院", "学院楼", "#d8cdb9", 26, "航空航天学院教学科研楼。"),
    ("pharmacy", "庄瑾楼（药学院）", "药学院（庄瑾楼）", "学院楼", "#d8cdb9", 22, "药学院教学科研楼。"),
    ("publichealth", "曾宪梓楼（公共卫生学院）", "公共卫生学院（曾宪梓楼）", "学院楼", "#d8cdb9", 22, "公共卫生学院教学科研楼。"),
    ("medical", "成义楼", "医学院（成义楼）", "学院楼", "#d8cdb9", 24, "医学院教学科研楼。"),
    ("life", "黄朝阳楼（生命科学学院）", "生命科学学院（黄朝阳楼）", "学院楼", "#d8cdb9", 24, "生命科学学院教学科研楼。"),
    ("informatics", "信息学院（国家示范性软件学院）", "信息学院", "学院楼", "#d8cdb9", 24, "信息学院教学科研楼，也是这个课程项目的大本营。"),
    ("exchange", "国际学术交流中心", "国际学术交流中心", "生活", "#8f8a80", 16, "学术交流、会议和来访接待的场所。"),
    ("activity", "林积灿楼（学生活动中心）", "学生活动中心（小巨蛋）", "生活", "#b98a5e", 14, "社团活动、演出和讲座常在这里举办。"),
    ("gym", "综合体育馆", "爱秋体育馆（综合体育馆）", "体育", "#a9a195", 15, "综合体育馆，篮球、羽毛球和大型活动场地。"),
    ("swimming", "佘明培游泳馆", "佘明培游泳馆", "体育", "#9fb3bd", 10, "游泳馆，体育课和日常开放使用。"),
    ("canteen-jf", "竞丰餐厅", "竞丰餐厅", "食堂", "#c9a26b", 11, "东区食堂，靠近教学区和学生公寓。"),
    ("canteen-ft", "丰庭餐厅", "丰庭餐厅", "食堂", "#c9a26b", 11, "西区食堂，靠近学生公寓和二期运动场。"),
    ("lab", "能源材料大楼", "嘉庚创新实验室（能源材料大楼）", "学院楼", "#a9a195", 10, "能源材料与嘉庚创新实验室。"),
    ("complex", "综合楼", "综合楼", "生活", "#8f8a80", 12, "综合服务楼。"),
    ("dorm-fr", "芙蓉1", "学生公寓（芙蓉）", "生活", "#b9b2a7", 21, "东区学生公寓，芙蓉楼群。"),
    ("dorm-na", "南安1", "学生公寓（南安）", "生活", "#b9b2a7", 21, "东区学生公寓，南安楼群。"),
    ("dorm-bx", "博学1", "学生公寓（博学）", "生活", "#b9b2a7", 21, "北区学生公寓，博学楼群。"),
    ("dorm-yx", "映雪1", "学生公寓（映雪）", "生活", "#b9b2a7", 21, "北区学生公寓，映雪楼群。"),
    ("dorm-guo", "国光1", "学生公寓（国光）", "生活", "#b9b2a7", 21, "西区学生公寓，国光楼群。"),
    ("dorm-ling", "凌云1", "学生公寓（凌云）", "生活", "#b9b2a7", 21, "西区学生公寓，凌云楼群。"),
    ("dorm-du", "笃行1", "学生公寓（笃行）", "生活", "#b9b2a7", 21, "西区学生公寓，笃行楼群。"),
    ("dorm-zs", "至善1", "学生公寓（至善）", "生活", "#b9b2a7", 21, "西区学生公寓，至善楼群。"),
]

buildings = []
named_fp = {}
used = set()

for slug, oname, label, cat, color, h, desc in LABELS:
    ids = byname.get(oname)
    if not ids:
        print("MISSING:", oname)
        continue
    bid = ids[0]
    h = height_override.get(slug, h)
    poly = poly_scene(bid)
    anc = centroid(poly)
    xs = [p[0] for p in poly]
    zs = [p[1] for p in poly]
    w = max(4.0, round(max(xs) - min(xs), 1))
    d = max(4.0, round(max(zs) - min(zs), 1))
    area_m2 = area(poly) * SCALE * SCALE
    parcel = slug != "library" and (slug in ("lab", "life") or area_m2 > 25000)
    used.add(bid)
    buildings.append({
        "id": slug, "name": label, "category": cat,
        "x": anc[0], "z": anc[1], "w": w, "d": d, "h": h,
        "color": color, "desc": desc, "parcel": parcel,
    })
    named_fp[slug] = {"poly": poly, "anchor": anc}

print("labeled", len(buildings))

# main building: absent from the API, placed between 文宣楼 and 坤銮楼
mid_lon = (118.309869 + 118.312579) / 2
mid_lat = (24.605398 + 24.605672) / 2
mx, mz = proj_gcj(mid_lon, mid_lat)
zhulou_poly = [
    [mx - 6.0, mz - 4.0], [mx + 6.0, mz - 4.0],
    [mx + 6.0, mz + 4.0], [mx - 6.0, mz + 4.0],
]
buildings.append({
    "id": "zhulou", "name": "主楼", "category": "教学楼",
    "x": mx, "z": mz, "w": 12, "d": 8,
    "h": height_override.get("zhulou", 20),
    "color": "#c8a97e", "desc": "主楼群中的核心建筑，与文宣楼、坤銮楼、学武楼共同组成教学区。",
    "parcel": False,
})
named_fp["zhulou"] = {"poly": zhulou_poly, "anchor": [mx, mz]}

# library courtyard hole
lib_poly = named_fp["library"]["poly"]
lxs = [p[0] for p in lib_poly]
lzs = [p[1] for p in lib_poly]
lcx = (min(lxs) + max(lxs)) / 2
lcz = (min(lzs) + max(lzs)) / 2
lhw = (max(lxs) - min(lxs)) * 0.32
lhd = (max(lzs) - min(lzs)) * 0.32
named_fp["library"]["holes"] = [[
    [lcx - lhw, lcz - lhd], [lcx + lhw, lcz - lhd],
    [lcx + lhw, lcz + lhd], [lcx - lhw, lcz + lhd],
]]

# move the main building just south of the library
new_z = max(lzs) + 2.0
dz = new_z - mz
for b in buildings:
    if b["id"] == "zhulou":
        b["z"] = new_z
named_fp["zhulou"]["poly"] = [[p[0], p[1] + dz] for p in zhulou_poly]
named_fp["zhulou"]["anchor"] = [mx, new_z]

# ---------------------------------------------------------------- generic set
DORM_KW = ["芙蓉", "南安", "博学", "映雪", "凌云", "国光", "笃行", "至善", "丰庭"]


def generic_height(name):
    if any(k in name for k in DORM_KW):
        return 21
    if "餐厅" in name:
        return 11
    if "学院" in name or "楼" in name:
        return 20
    return 12


SKIP = ["运动场", "篮球场", "排球场", "网球场", "高尔夫", "广场", "八闽园", "车库", "幼儿园"]
generic = []
for bid, pts in polys_wgs.items():
    if bid in used:
        continue
    name = info.get(bid, {}).get("name", "")
    if any(k in name for k in SKIP):
        continue
    poly = poly_scene(bid)
    anc = centroid(poly)
    a = area(poly)
    if a < 2:
        continue
    area_m2 = a * SCALE * SCALE
    xs = [p[0] for p in poly]
    zs = [p[1] for p in poly]
    bbox_m = max(max(xs) - min(xs), max(zs) - min(zs)) * SCALE
    ground = area_m2 > 25000 or bbox_m > 150
    generic.append({
        "x": anc[0], "z": anc[1], "area": round(a, 1),
        "h": 0 if ground else generic_height(name),
        "ground": ground,
        "poly": poly,
    })

# buildings without a footprint get a small schematic rectangle
seen = set()
for bid, b in info.items():
    if bid in polys_wgs:
        continue
    key = (b["name"], round(b["location"]["x"], 6), round(b["location"]["y"], 6))
    if key in seen:
        continue
    seen.add(key)
    cx, cz = proj_gcj(b["location"]["x"], b["location"]["y"])
    generic.append({
        "x": cx, "z": cz, "area": 24, "h": 12, "ground": False,
        "poly": [[cx - 4, cz - 3], [cx + 4, cz - 3], [cx + 4, cz + 3], [cx - 4, cz + 3]],
    })

generic.sort(key=lambda g: -g["area"])
print("generic", len(generic), "ground parcels", sum(1 for g in generic if g["ground"]))

# ---------------------------------------------------------------- fields
def field_of(name):
    ids = byname.get(name)
    if not ids:
        return None
    poly = poly_scene(ids[0])
    c = centroid(poly)
    rx = max(abs(x - c[0]) for x, _ in poly)
    rz = max(abs(z - c[1]) for _, z in poly)
    return {"x": c[0], "z": c[1], "rx": round(rx, 1), "rz": round(rz, 1)}


fields = [f for f in (field_of("一期运动场"), field_of("二期运动场")) if f]

# ---------------------------------------------------------------- roads / lake / underground
def road(lon1, lat1, lon2, lat2, width):
    a = proj_gcj(lon1, lat1)
    b = proj_gcj(lon2, lat2)
    return {"x1": a[0], "z1": a[1], "x2": b[0], "z2": b[1], "width": width}


roads = [
    road(118.2980, 24.6020, 118.3208, 24.6020, 0.9),   # 翔安南路
    road(118.3005, 24.6150, 118.3205, 24.6150, 0.8),   # 翔安北路
    road(118.2995, 24.6020, 118.2995, 24.6150, 0.8),   # 西侧
    road(118.3205, 24.6020, 118.3205, 24.6150, 0.8),   # 东侧
    road(118.3115, 24.6020, 118.3115, 24.6060, 0.8),   # 南门中轴
    road(118.3030, 24.6078, 118.3190, 24.6078, 0.8),   # 芙蓉路
]

lakes = [{
    "x": 28.0, "z": -52.0,
    "poly": [
        [2.4, -60.5], [7.3, -62.3], [14.6, -61.7], [20.7, -59.9],
        [26.8, -58.1], [31.7, -57.5], [36.5, -59.9], [41.4, -62.3],
        [45.7, -61.7], [49.3, -59.3], [52.3, -55.7], [54.8, -51.4],
        [56.0, -47.1], [54.2, -43.5], [50.5, -41.7], [46.3, -42.3],
        [42.6, -44.1], [39.0, -45.9], [35.3, -45.3], [31.7, -42.9],
        [26.8, -41.7], [20.7, -41.7], [14.6, -42.9], [8.5, -45.3],
        [3.7, -48.3], [0.6, -52.6], [0.0, -56.9],
    ],
    "holes": [[
        [41.4, -59.3], [48.7, -59.3], [51.1, -54.4],
        [49.9, -49.6], [43.8, -48.3], [39.6, -50.8], [39.0, -55.7],
    ]],
}]

# 把手绘湖形居中放到图书馆和学生活动中心之间（坐标基准变了也不跑偏）
_act = next(b for b in buildings if b["id"] == "activity")
_lib = named_fp["library"]["anchor"]
_lcx = (_lib[0] + _act["x"]) / 2
_lcz = (_lib[1] + _act["z"]) / 2
_dx = _lcx - 28.0
_dz = _lcz + 52.0
lakes[0]["poly"] = [[round(p[0] + _dx, 1), round(p[1] + _dz, 1)] for p in lakes[0]["poly"]]
lakes[0]["holes"] = [
    [[round(p[0] + _dx, 1), round(p[1] + _dz, 1)] for p in h] for h in lakes[0]["holes"]
]
lakes[0]["x"] = round(_lcx, 1)
lakes[0]["z"] = round(_lcz, 1)

underground = {
    "parking": {
        "x": proj_gcj(118.311011, 24.605749)[0],
        "z": proj_gcj(118.311011, 24.605749)[1],
        "w": 26, "d": 18, "depth": 1.2,
    },
    "tunnels": [
        {"x1": proj_gcj(118.311011, 24.605749)[0], "z1": proj_gcj(118.311011, 24.605749)[1],
         "x2": proj_gcj(118.309869, 24.605398)[0], "z2": proj_gcj(118.309869, 24.605398)[1], "width": 0.8},
        {"x1": proj_gcj(118.311011, 24.605749)[0], "z1": proj_gcj(118.311011, 24.605749)[1],
         "x2": proj_gcj(118.312579, 24.605672)[0], "z2": proj_gcj(118.312579, 24.605672)[1], "width": 0.8},
    ],
}

js_data = (
    "window.CAMPUS = {\n  origin: "
    + json.dumps({"lon": round(lon0, 6), "lat": round(lat0, 6), "scale": SCALE}, ensure_ascii=False)
    + ",\n  buildings: " + json.dumps(buildings, ensure_ascii=False, indent=2)
    + ",\n  roads: " + json.dumps(roads, ensure_ascii=False)
    + ",\n  lakes: " + json.dumps(lakes, ensure_ascii=False)
    + ",\n  fields: " + json.dumps(fields, ensure_ascii=False)
    + ",\n  underground: " + json.dumps(underground, ensure_ascii=False)
    + "\n};\n"
)
open(os.path.join(OUT, "data.js"), "w", encoding="utf-8").write(js_data)
open(os.path.join(OUT, "named_footprints.js"), "w", encoding="utf-8").write(
    "window.NAMED_FOOTPRINTS = " + json.dumps(named_fp, ensure_ascii=False, separators=(",", ":")) + ";\n"
)
open(os.path.join(OUT, "footprints.js"), "w", encoding="utf-8").write(
    "window.FOOTPRINTS = " + json.dumps(generic, ensure_ascii=False, separators=(",", ":")) + ";\n"
)

pts = [p for v in named_fp.values() for p in v["poly"]] + [p for g in generic for p in g["poly"]]
print("extent x", min(p[0] for p in pts), max(p[0] for p in pts), "z", min(p[1] for p in pts), max(p[1] for p in pts))
print("wrote data.js / named_footprints.js / footprints.js")
