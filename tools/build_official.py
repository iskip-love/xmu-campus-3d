"""Generate campus data from the official XMU campus map API.

Inputs (downloaded separately from https://map.xmu.edu.cn/openmap/mapi):
  bd.json      /bd/v1/list   -> building names + point coordinates
  bound.json   /bd/v1/bound  -> building footprint polygons

Outputs:
  js/data.js
  js/named_footprints.js
  js/footprints.js
"""
import json
import math
import os

TMP = r"C:\Users\iskip\AppData\Local\Temp"
OUT = r"D:\Users\iskip\Desktop\xmu-campus-3d\js"

bd = json.load(open(os.path.join(TMP, "xmu_bd.json"), encoding="utf-8"))
bo = json.load(open(os.path.join(TMP, "xmu_bound.json"), encoding="utf-8"))

info = {b["id"]: b for b in bd["result"] if b.get("campusId") == 377508}
polys = {}
for it in bo["result"]:
    if it["id"] in info and it.get("bound", {}).get("points"):
        polys[it["id"]] = it["bound"]["points"]

print("xiang'an buildings", len(info), "polygons", len(polys))

lon0, lat0 = 118.3114768, 24.6044934
m_lon = 111320 * math.cos(math.radians(lat0))
m_lat = 110540
scale = 6.65


def proj(lon, lat):
    return (
        round((lon - lon0) * m_lon / scale, 1),
        round(-(lat - lat0) * m_lat / scale, 1),
    )


def poly_scene(pts):
    return [list(proj(p["x"], p["y"])) for p in pts]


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
for i, b in info.items():
    if i in polys:
        byname.setdefault(b["name"], []).append(i)

# slug, official name, display name, category, color, height, description
LABELS = [
    ("library", "德旺图书馆", "德旺图书馆", "图书馆", "#c0392b", 22, "校园学习中心，藏书、自习和借阅服务集中在这里。"),
    ("wenxuan", "文宣楼", "文宣楼", "教学楼", "#2980b9", 16, "主楼群中的公共教学楼。"),
    ("kunluan", "坤銮楼（国际学院/海外教育学院）", "坤銮楼（二号楼）", "教学楼", "#3498db", 16, "公共教学楼，国际学院/海外教育学院所在地。"),
    ("xuewu", "学武楼", "学武楼（一号楼）", "教学楼", "#5dade2", 16, "公共教学楼，主要授课楼之一。"),
    ("environment", "金泉楼（环境与生态学院）", "环境与生态学院（金泉楼）", "学院楼", "#16a085", 16, "环境与生态学院教学科研楼。"),
    ("energy", "能源学院", "能源学院（和木楼）", "学院楼", "#8e44ad", 15, "能源学院教学科研楼。"),
    ("ocean", "希平楼（海洋与地球学院）", "海洋与地球学院（希平楼）", "学院楼", "#1abc9c", 16, "海洋与地球学院教学科研楼。"),
    ("electronics", "南存钿楼（电子科学与技术学院）", "电子科学与技术学院（南存钿楼）", "学院楼", "#2ecc71", 16, "电子科学与技术学院教学科研楼。"),
    ("aerospace", "航空航天学院", "航空航天学院", "学院楼", "#d35400", 17, "航空航天学院教学科研楼。"),
    ("pharmacy", "庄瑾楼（药学院）", "药学院（庄瑾楼）", "学院楼", "#27ae60", 15, "药学院教学科研楼。"),
    ("publichealth", "曾宪梓楼（公共卫生学院）", "公共卫生学院（曾宪梓楼）", "学院楼", "#2ecc71", 15, "公共卫生学院教学科研楼。"),
    ("medical", "成义楼", "医学院（成义楼）", "学院楼", "#e74c3c", 17, "医学院教学科研楼。"),
    ("life", "黄朝阳楼（生命科学学院）", "生命科学学院（黄朝阳楼）", "学院楼", "#27ae60", 17, "生命科学学院教学科研楼。"),
    ("informatics", "信息学院（国家示范性软件学院）", "信息学院", "学院楼", "#2c3e50", 16, "信息学院教学科研楼，也是这个课程项目的大本营。"),
    ("exchange", "国际学术交流中心", "国际学术交流中心", "生活", "#9b59b6", 12, "学术交流、会议和来访接待的场所。"),
    ("activity", "林积灿楼（学生活动中心）", "学生活动中心（小巨蛋）", "生活", "#e67e22", 12, "社团活动、演出和讲座常在这里举办。"),
    ("gym", "综合体育馆", "爱秋体育馆（综合体育馆）", "体育", "#d35400", 14, "综合体育馆，篮球、羽毛球和大型活动场地。"),
    ("swimming", "佘明培游泳馆", "佘明培游泳馆", "体育", "#3498db", 10, "游泳馆，体育课和日常开放使用。"),
    ("canteen-jf", "竞丰餐厅", "竞丰餐厅", "食堂", "#f1c40f", 9, "东区食堂，靠近教学区和学生公寓。"),
    ("canteen-ft", "丰庭餐厅", "丰庭餐厅", "食堂", "#f39c12", 9, "西区食堂，靠近学生公寓和二期运动场。"),
    ("lab", "能源材料大楼", "嘉庚创新实验室（能源材料大楼）", "学院楼", "#7f8c8d", 10, "能源材料与嘉庚创新实验室。"),
    ("complex", "综合楼", "综合楼", "生活", "#f39c12", 12, "综合服务楼。"),
    ("dorm-fr", "芙蓉1", "学生公寓（芙蓉）", "生活", "#95a5a6", 18, "东区学生公寓，芙蓉楼群。"),
    ("dorm-na", "南安1", "学生公寓（南安）", "生活", "#95a5a6", 18, "东区学生公寓，南安楼群。"),
    ("dorm-bx", "博学1", "学生公寓（博学）", "生活", "#95a5a6", 18, "北区学生公寓，博学楼群。"),
    ("dorm-yx", "映雪1", "学生公寓（映雪）", "生活", "#95a5a6", 18, "北区学生公寓，映雪楼群。"),
    ("dorm-guo", "国光1", "学生公寓（国光）", "生活", "#95a5a6", 18, "西区学生公寓，国光楼群。"),
    ("dorm-ling", "凌云1", "学生公寓（凌云）", "生活", "#95a5a6", 18, "西区学生公寓，凌云楼群。"),
    ("dorm-du", "笃行1", "学生公寓（笃行）", "生活", "#95a5a6", 18, "西区学生公寓，笃行楼群。"),
    ("dorm-zs", "至善1", "学生公寓（至善）", "生活", "#95a5a6", 18, "西区学生公寓，至善楼群。"),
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
    poly = poly_scene(polys[bid])
    anc = centroid(poly)
    xs = [p[0] for p in poly]
    zs = [p[1] for p in poly]
    w = max(4.0, round(max(xs) - min(xs), 1))
    d = max(4.0, round(max(zs) - min(zs), 1))
    used.add(bid)
    buildings.append({
        "id": slug, "name": label, "category": cat,
        "x": anc[0], "z": anc[1], "w": w, "d": d, "h": h,
        "color": color, "desc": desc,
    })
    named_fp[slug] = {"poly": poly, "anchor": anc}

print("labeled", len(buildings))

# 主楼不在官方接口里，但总平面图上位于文宣楼和坤銮楼之间，补一个多边形
mid_lon = (118.309869 + 118.312579) / 2
mid_lat = (24.605398 + 24.605672) / 2
mx, mz = proj(mid_lon, mid_lat)
zhulou_poly = [
    [mx - 6.0, mz - 4.0], [mx + 6.0, mz - 4.0],
    [mx + 6.0, mz + 4.0], [mx - 6.0, mz + 4.0],
]
buildings.append({
    "id": "zhulou", "name": "主楼", "category": "教学楼",
    "x": mx, "z": mz, "w": 12, "d": 8, "h": 20,
    "color": "#34495e", "desc": "主楼群中的核心建筑，与文宣楼、坤銮楼、学武楼共同组成教学区。",
})
named_fp["zhulou"] = {"poly": zhulou_poly, "anchor": [mx, mz]}

# 图书馆中庭：在官方外轮廓里挖一个洞，俯视时能看到四翼和天井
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

# 主楼移到图书馆南侧，避免被图书馆轮廓盖住
new_z = max(lzs) + 4.0
dz = new_z - mz
for b in buildings:
    if b["id"] == "zhulou":
        b["z"] = new_z
named_fp["zhulou"]["poly"] = [[p[0], p[1] + dz] for p in zhulou_poly]
named_fp["zhulou"]["anchor"] = [mx, new_z]

# 相对高度：按常见层高估算，统一 4m 层高
HEIGHTS = {
    "library": 26, "wenxuan": 20, "zhulou": 20, "kunluan": 20, "xuewu": 20,
    "environment": 24, "energy": 22, "ocean": 24, "electronics": 24,
    "aerospace": 26, "pharmacy": 22, "publichealth": 22, "medical": 24,
    "life": 24, "informatics": 24, "exchange": 16, "activity": 14,
    "gym": 15, "swimming": 10, "canteen-jf": 9, "canteen-ft": 9,
    "lab": 12, "complex": 12,
    "dorm-fr": 21, "dorm-na": 21, "dorm-bx": 21, "dorm-yx": 21,
    "dorm-guo": 21, "dorm-ling": 21, "dorm-du": 21, "dorm-zs": 21,
}
for b in buildings:
    b["h"] = HEIGHTS.get(b["id"], b["h"])

SKIP = ["运动场", "篮球场", "排球场", "网球场", "高尔夫", "广场", "八闽园", "车库", "幼儿园"]
generic = []
for bid, pts in polys.items():
    if bid in used:
        continue
    name = info.get(bid, {}).get("name", "")
    if any(k in name for k in SKIP):
        continue
    poly = poly_scene(pts)
    anc = centroid(poly)
    a = area(poly)
    if a < 2:
        continue
    generic.append({"x": anc[0], "z": anc[1], "area": round(a, 1), "poly": poly})

# 官方数据里没有轮廓的少数建筑，用小的示意轮廓补上，避免"楼不见了"
seen = set()
for bid, b in info.items():
    if bid in polys:
        continue
    key = (b["name"], round(b["location"]["x"], 6), round(b["location"]["y"], 6))
    if key in seen:
        continue
    seen.add(key)
    cx, cz = proj(b["location"]["x"], b["location"]["y"])
    generic.append({
        "x": cx, "z": cz, "area": 24,
        "poly": [[cx - 4, cz - 3], [cx + 4, cz - 3], [cx + 4, cz + 3], [cx - 4, cz + 3]],
    })

generic.sort(key=lambda g: -g["area"])
print("generic", len(generic))


def field_of(name):
    ids = byname.get(name)
    if not ids:
        return None
    poly = poly_scene(polys[ids[0]])
    c = centroid(poly)
    rx = max(abs(x - c[0]) for x, _ in poly)
    rz = max(abs(z - c[1]) for _, z in poly)
    return {"x": c[0], "z": c[1], "rx": round(rx, 1), "rz": round(rz, 1)}


fields = [f for f in (field_of("一期运动场"), field_of("二期运动场")) if f]


def road(lon1, lat1, lon2, lat2, width):
    a = proj(lon1, lat1)
    b = proj(lon2, lat2)
    return {"x1": a[0], "z1": a[1], "x2": b[0], "z2": b[1], "width": width}


roads = [
    road(118.2980, 24.6020, 118.3208, 24.6020, 5),   # 翔安南路
    road(118.3005, 24.6150, 118.3205, 24.6150, 4),   # 翔安北路
    road(118.2995, 24.6020, 118.2995, 24.6150, 4),   # 西侧
    road(118.3205, 24.6020, 118.3205, 24.6150, 4),   # 东侧
    road(118.3115, 24.6020, 118.3115, 24.6060, 4),   # 南门中轴
    road(118.3030, 24.6078, 118.3190, 24.6078, 4),   # 芙蓉路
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

underground = {
    # 停车场放在图书馆正下方，避免和芙蓉湖重叠
    "parking": {"x": proj(118.311011, 24.605749)[0], "z": proj(118.311011, 24.605749)[1], "w": 26, "d": 18, "depth": 6},
    "tunnels": [
        {"x1": proj(118.311011, 24.605749)[0], "z1": proj(118.311011, 24.605749)[1],
         "x2": proj(118.309869, 24.605398)[0], "z2": proj(118.309869, 24.605398)[1], "width": 3},
        {"x1": proj(118.311011, 24.605749)[0], "z1": proj(118.311011, 24.605749)[1],
         "x2": proj(118.312579, 24.605672)[0], "z2": proj(118.312579, 24.605672)[1], "width": 3},
    ],
}

js_data = (
    "window.CAMPUS = {\n  buildings: "
    + json.dumps(buildings, ensure_ascii=False, indent=2)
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
