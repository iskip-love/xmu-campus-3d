"""Generate campus scene data from OpenStreetMap (WGS-84) raw extracts.

Data flow:
  data/raw/osm/*.json   Overpass API extracts (buildings, highways, water,
                        leisure, landuse, amenity) in WGS-84
        -> local metric projection -> js/data.js, js/named_footprints.js,
           js/footprints.js

OSM geometry is aligned with satellite imagery, while the old XMU map API
polygons (GCJ-02) were systematically shifted by 20-35 m and the lake/roads
were hand-drawn. OSM is now the geometry source for buildings, roads, lakes
and sports fields. Display names/categories/descriptions are curated in this
script (with some names recovered from the XMU map API list).

The scene uses 1 unit = 6.65 m horizontally. Heights are stored in meters
and divided by SCALE in scene.js, so proportions stay consistent.
"""
import csv
import json
import math
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
OSM = os.path.join(RAW, "osm")
OUT = os.path.join(ROOT, "js")
SCALE = 6.65  # meters per scene unit (horizontal)

# Fixed reference point (WGS-84) near the centre of the campus. Keeping the
# origin fixed means the camera and ground plane do not shift between builds.
ORIGIN_LON = 118.305375
ORIGIN_LAT = 24.612723

M_LON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))
M_LAT = 110540.0

# Campus bounding box in WGS-84 (excludes surrounding villages, the east-side
# off-campus apartments beyond 沙美路, and the university science park south
# of 翔安南路).
CAMPUS_RECT = (118.2923, 24.6045, 118.3154, 24.6214)  # lon_min, lat_min, lon_max, lat_max
# Slightly wider rectangle used to clip perimeter arterial roads.
PERIM_RECT = (118.2895, 24.6025, 118.3165, 24.6220)
PERIM_NAMES = {"翔安南路", "翔安南路辅道", "翔安南路辅路", "沙美路"}


# ---------------------------------------------------------------- projection
def proj(lon, lat):
    return (
        round((lon - ORIGIN_LON) * M_LON / SCALE, 1),
        round(-(lat - ORIGIN_LAT) * M_LAT / SCALE, 1),
    )


def proj_ring(ring):
    out = []
    for lon, lat in ring:
        p = proj(lon, lat)
        if not out or out[-1] != p:
            out.append([p[0], p[1]])
    if len(out) > 1 and out[0] == out[-1]:
        out.pop()
    return out


def poly_area_units(poly):
    a = 0.0
    for i in range(len(poly)):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % len(poly)]
        a += x1 * z2 - x2 * z1
    return abs(a) / 2.0


def poly_area_m2(poly):
    return poly_area_units(poly) * SCALE * SCALE


def poly_centroid(poly):
    a = 0.0
    cx = 0.0
    cz = 0.0
    for i in range(len(poly)):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % len(poly)]
        cross = x1 * z2 - x2 * z1
        a += cross
        cx += (x1 + x2) * cross
        cz += (z1 + z2) * cross
    if abs(a) < 1e-9:
        return (
            round(sum(p[0] for p in poly) / len(poly), 1),
            round(sum(p[1] for p in poly) / len(poly), 1),
        )
    return (round(cx / (3.0 * a), 1), round(cz / (3.0 * a), 1))


def bbox_of(poly):
    xs = [p[0] for p in poly]
    zs = [p[1] for p in poly]
    return min(xs), max(xs), min(zs), max(zs)


def in_rect(lon, lat, rect):
    return rect[0] <= lon <= rect[2] and rect[1] <= lat <= rect[3]


def point_in_poly(lon, lat, ring):
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > lat) != (yj > lat):
            xcross = (xj - xi) * (lat - yi) / (yj - yi) + xi
            if lon < xcross:
                inside = not inside
        j = i
    return inside


def point_in_any(lon, lat, rings):
    return any(point_in_poly(lon, lat, r) for r in rings)


def clip_polyline_rect(pts, rect):
    """Liang-Barsky clip a lon/lat polyline to an axis-aligned rectangle.
    Returns a list of polylines (each a list of (lon, lat))."""
    lon_min, lat_min, lon_max, lat_max = rect

    def clip_segment(a, b):
        x1, y1 = a
        x2, y2 = b
        dx = x2 - x1
        dy = y2 - y1
        p = [-dx, dx, -dy, dy]
        q = [x1 - lon_min, lon_max - x1, y1 - lat_min, lat_max - y1]
        u1, u2 = 0.0, 1.0
        for pi, qi in zip(p, q):
            if abs(pi) < 1e-15:
                if qi < 0:
                    return None
                continue
            r = qi / pi
            if pi < 0:
                if r > u2:
                    return None
                if r > u1:
                    u1 = r
            else:
                if r < u1:
                    return None
                if r < u2:
                    u2 = r
        return (x1 + u1 * dx, y1 + u1 * dy), (x1 + u2 * dx, y1 + u2 * dy)

    out = []
    current = []
    for i in range(len(pts) - 1):
        seg = clip_segment(pts[i], pts[i + 1])
        if seg is None:
            if len(current) >= 2:
                out.append(current)
            current = []
            continue
        a, b = seg
        if current and abs(current[-1][0] - a[0]) < 1e-12 and abs(current[-1][1] - a[1]) < 1e-12:
            current.append(b)
        else:
            if len(current) >= 2:
                out.append(current)
            current = [a, b]
    if len(current) >= 2:
        out.append(current)
    return out


# ---------------------------------------------------------------- OSM loading
def load_layer(filename):
    path = os.path.join(OSM, filename)
    data = json.load(open(path, encoding="utf-8"))["elements"]
    nodes = {e["id"]: (e["lon"], e["lat"]) for e in data if e["type"] == "node"}
    ways = {e["id"]: e for e in data if e["type"] == "way"}
    rels = [e for e in data if e["type"] == "relation"]
    return nodes, ways, rels


def assemble_rings(way_ids, ways):
    """Stitch member ways of a multipolygon into closed rings (node id based)."""
    segs = []
    for wid in way_ids:
        w = ways.get(wid)
        if not w or len(w.get("nodes", [])) < 2:
            continue
        segs.append(list(w["nodes"]))
    rings = []
    used = [False] * len(segs)
    for i in range(len(segs)):
        if used[i]:
            continue
        used[i] = True
        ring = segs[i][:]
        if ring[0] != ring[-1]:
            changed = True
            while changed and ring[0] != ring[-1]:
                changed = False
                for j in range(len(segs)):
                    if used[j]:
                        continue
                    s = segs[j]
                    if s[0] == ring[-1]:
                        ring += s[1:]
                    elif s[-1] == ring[-1]:
                        ring += list(reversed(s))[1:]
                    elif s[-1] == ring[0]:
                        ring = s[:-1] + ring
                    elif s[0] == ring[0]:
                        ring = list(reversed(s))[:-1] + ring
                    else:
                        continue
                    used[j] = True
                    changed = True
                    break
        if len(ring) > 1 and ring[0] == ring[-1]:
            ring = ring[:-1]
        if len(ring) >= 3:
            rings.append(ring)
    return rings


# ---------------------------------------------------------------- naming / style
# Repair mojibake present in the OSM extract (映雪 was stored as GBK bytes
# decoded as UTF-8) and apply curated display names.
MOJIBAKE_FIX = {"ӳѩ": "映雪"}

NAME_FIX = {
    "3号楼德旺图书馆": "德旺图书馆",
    "4号楼文轩楼": "文宣楼",
    "2号楼坤銮楼": "坤銮楼（二号楼）",
    "1号楼学武楼": "学武楼（一号楼）",
    "爱秋体育馆": "爱秋体育馆（综合体育馆）",
    "一期竞丰餐厅": "竞丰餐厅",
    "近海海洋环境科学国家重点实验室（周隆泉楼）": "周隆泉楼（近海海洋环境科学国家重点实验室）",
    "国家传染病诊断试剂与疫苗工程技术研究中心（椭圆楼）": "椭圆楼（国家传染病诊断试剂与疫苗工程技术研究中心）",
    "细胞应激生物学国家重点实验室（跃进楼）": "跃进楼（细胞应激生物学国家重点实验室）",
    "嘉庚创新实验室1号楼": "嘉庚创新实验室1号楼",
    "嘉庚创新实验室2#楼": "嘉庚创新实验室2号楼",
    "嘉庚创新实验室3#楼": "嘉庚创新实验室3号楼",
    "嘉庚创新实验室4#楼": "嘉庚创新实验室4号楼",
    "嘉庚创新实验室5#楼": "嘉庚创新实验室5号楼",
    "国际学术交流中心": "国际学术交流中心",
    "学生活动中心（林积灿楼）": "学生活动中心（林积灿楼）",
    "成义楼": "医学院（成义楼）",
    "翔安校区主楼群5号楼": "5号楼（主楼群）",
}

# Feature ids (OSM relation id) whose display name differs structurally.
REL_NAME_FIX = {
    "r20411772": "5号楼（主楼群）",
    "r20411771": "文宣楼",
    "r20411770": "学武楼（一号楼）",
    "r20411769": "坤銮楼（二号楼）",
}

# Names from the XMU map API list recovered for OSM dorm footprints that have
# no name tag. Matched uniquely after aligning the API's ~20 m systematic
# offset with OSM; ambiguous near-duplicates are left unnamed.
DORM_NAME_BY_FEATURE = {
    "w935741295": "博学10",
    "w935741294": "博学4",
    "w935741288": "博学6",
    "w935741292": "博学8",
    "w935745345": "笃行2",
    "w935745344": "笃行7",
    "w935745343": "笃行9",
    "w935752697": "丰庭1",
    "w935752676": "丰庭3",
    "w935745341": "国光10",
    "w935745342": "国光8",
    "w935741298": "凌云1",
    "w935741297": "凌云2",
    "w935741296": "凌云3",
}

SLUGS = {
    "德旺图书馆": "library",
    "文宣楼": "wenxuan",
    "坤銮楼（二号楼）": "kunluan",
    "学武楼（一号楼）": "xuewu",
    "环境与生态学院（金泉楼）": "environment",
    "能源学院（和木楼）": "energy",
    "海洋与地球学院（希平楼）": "ocean",
    "电子科学与技术学院（南存钿楼）": "electronics",
    "航空航天学院": "aerospace",
    "药学院（庄瑾楼）": "pharmacy",
    "公共卫生学院（曾宪梓楼）": "publichealth",
    "医学院（成义楼）": "medical",
    "生命科学学院（黄朝阳楼）": "life",
    "国际学术交流中心": "exchange",
    "学生活动中心（林积灿楼）": "activity",
    "爱秋体育馆（综合体育馆）": "gym",
    "佘明培游泳馆": "swimming",
    "竞丰餐厅": "canteen-jf",
    "丰庭餐厅": "canteen-ft",
    "一期综合楼": "complex",
    "5号楼（主楼群）": "zhulou",
}

COLORS = {
    "图书馆": "#c0392b",
    "教学楼": "#c8a97e",
    "学院楼": "#d8cdb9",
    "食堂": "#c9a26b",
    "生活": "#b9b2a7",
    "体育": "#a9a195",
}

DESC = {
    "德旺图书馆": "校园学习中心，藏书、自习和借阅服务集中在这里。",
    "文宣楼": "主楼群4号楼，公共教学楼。",
    "坤銮楼（二号楼）": "主楼群2号楼，公共教学楼，国际学院/海外教育学院所在地。",
    "学武楼（一号楼）": "主楼群1号楼，公共教学楼，主要授课楼之一。",
    "5号楼（主楼群）": "主楼群5号楼，公共教学楼。",
    "环境与生态学院（金泉楼）": "环境与生态学院教学科研楼。",
    "能源学院（和木楼）": "能源学院教学科研楼。",
    "海洋与地球学院（希平楼）": "海洋与地球学院教学科研楼。",
    "电子科学与技术学院（南存钿楼）": "电子科学与技术学院教学科研楼。",
    "航空航天学院": "航空航天学院教学科研楼。",
    "药学院（庄瑾楼）": "药学院教学科研楼。",
    "公共卫生学院（曾宪梓楼）": "公共卫生学院教学科研楼。",
    "医学院（成义楼）": "医学院教学科研楼。",
    "生命科学学院（黄朝阳楼）": "生命科学学院教学科研楼。",
    "国际学术交流中心": "学术交流、会议和来访接待的场所。",
    "学生活动中心（林积灿楼）": "社团活动、演出和讲座常在这里举办。",
    "爱秋体育馆（综合体育馆）": "综合体育馆，篮球、羽毛球和大型活动场地。",
    "佘明培游泳馆": "游泳馆，体育课和日常开放使用。",
    "竞丰餐厅": "东区食堂，靠近教学区和学生公寓。",
    "丰庭餐厅": "西区食堂，靠近学生公寓和二期运动场。",
    "思源餐厅": "学生餐厅，位于食堂与体育活动区之间。",
    "小巨蛋": "芙蓉湖东岸的标志性圆形建筑，常举办演出和活动。",
    "一期综合楼": "一期学生生活区综合服务楼。",
    "益海嘉里楼": "信息学院科研团队用房和学院公共活动空间（3号楼嘉信楼）。",
    "综合实验楼": "综合实验与科研楼。",
    "嘉庚创新实验室1号楼": "嘉庚创新实验室（能源材料大楼）楼组之一。",
    "嘉庚创新实验室2号楼": "嘉庚创新实验室（能源材料大楼）楼组之一。",
    "嘉庚创新实验室3号楼": "嘉庚创新实验室（能源材料大楼）楼组之一。",
    "嘉庚创新实验室4号楼": "嘉庚创新实验室（能源材料大楼）楼组之一。",
    "嘉庚创新实验室5号楼": "嘉庚创新实验室（能源材料大楼）楼组之一。",
    "周隆泉楼（近海海洋环境科学国家重点实验室）": "近海海洋环境科学国家重点实验室所在地。",
    "椭圆楼（国家传染病诊断试剂与疫苗工程技术研究中心）": "国家传染病诊断试剂与疫苗工程技术研究中心。",
    "跃进楼（细胞应激生物学国家重点实验室）": "细胞应激生物学国家重点实验室。",
    "醇醚酯化工清洁生产国家工程实验室": "化工清洁生产国家工程实验室。",
    "成智楼": "医学院教学科研楼。",
    "成伟楼": "医学院教学科研楼。",
    "爱礼楼": "医学院教学科研楼。",
    "新工科大楼": "新工科教学科研大楼。",
}

SKIP_NAME_RE = re.compile(r"^(\d+号梯|气体供应站|东门|主席台|1号梯)$")
SKIP_BUILDING_TYPES = {"roof", "carport", "garage_boxes"}


def categorize(name, tags):
    btype = tags.get("building", "")
    if "图书馆" in name:
        return "图书馆"
    if any(k in name for k in ("体育馆", "游泳馆", "运动场", "球场")):
        return "体育"
    if "餐厅" in name:
        return "食堂"
    if any(k in name for k in ("文宣楼", "坤銮楼", "学武楼", "主楼群", "教学楼", "公共教学")):
        return "教学楼"
    if any(k in name for k in ("学院", "金泉楼", "和木楼", "希平楼", "庄瑾楼", "曾宪梓楼",
                               "南存钿楼", "黄朝阳楼", "周隆泉楼", "椭圆楼", "跃进楼",
                               "嘉庚创新实验室", "实验室", "实验楼", "新工科大楼",
                               "成义楼", "成智楼", "成伟楼", "爱礼楼", "信楼",
                               "益海嘉里楼", "分子影像大楼", "曾辉楼", "天文台",
                               "教工俱乐部", "超珍楼", "能源材料", "实验动物")):
        return "学院楼"
    if any(k in name for k in ("公寓", "宿舍", "活动中心", "小巨蛋", "国际学术交流",
                               "综合楼", "服务中心", "幼儿园", "餐厅", "园", "苑",
                               "实验动物中心", "仓库", "车库", "站")):
        return "生活"
    if btype in ("dormitory", "apartments", "residential"):
        return "生活"
    if btype in ("college", "university"):
        return "学院楼"
    if re.match(r"^(芙蓉|南安|南光|国光|笃行|凌云|博学|映雪|毓秀|至善|丰庭)\d+$", name):
        return "生活"
    return "生活"


def clean_name(feature_id, tags):
    raw = tags.get("name") or tags.get("name:zh") or ""
    raw = raw.strip()
    for bad, good in MOJIBAKE_FIX.items():
        raw = raw.replace(bad, good)
    if feature_id in REL_NAME_FIX:
        return REL_NAME_FIX[feature_id]
    raw = NAME_FIX.get(raw, raw)
    if feature_id in DORM_NAME_BY_FEATURE:
        return DORM_NAME_BY_FEATURE[feature_id]
    return raw


def parse_levels(tags):
    for key in ("building:levels", "levels"):
        v = tags.get(key)
        if v is None:
            continue
        try:
            n = float(str(v).split(";")[0].strip())
            if 1 <= n <= 30:
                return n
        except ValueError:
            pass
    return None


# ---------------------------------------------------------------- height table
HEIGHTS_CSV = os.path.join(ROOT, "data", "heights.csv")
height_override = {}
if os.path.exists(HEIGHTS_CSV):
    with open(HEIGHTS_CSV, encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            try:
                name = (row.get("name") or row.get("id") or "").strip()
                h = float(row["height_m"])
                if name and h > 0:
                    height_override[name] = h
            except (KeyError, ValueError):
                pass


def building_height(name, category, tags, is_named):
    if name in height_override:
        return height_override[name]
    levels = parse_levels(tags)
    if levels is not None:
        return min(levels * 4.0, 80.0)
    if not is_named:
        btype = tags.get("building", "")
        if btype in ("dormitory", "apartments", "residential"):
            return 21.0
        if btype in ("greenhouse", "service", "guardhouse", "yes"):
            return 10.0
        return 14.0
    if category == "生活":
        if re.search(r"(公寓\d+|芙蓉\d+|南安\d+|南光\d+|国光\d+|笃行\d+|凌云\d+|博学\d+|映雪\d+|毓秀\d+|至善\d+|丰庭\d+)$", name):
            return 21.0
        return 14.0
    if category == "食堂":
        return 11.0
    if category == "体育":
        return 14.0
    if category == "教学楼":
        return 20.0
    if category == "学院楼":
        return 20.0
    if category == "图书馆":
        return 30.0
    return 14.0


def generic_desc(name, category):
    if name in DESC:
        return DESC[name]
    if re.match(r"^(芙蓉|南安|南光|国光|笃行|凌云|博学|映雪|毓秀|至善|丰庭)\d+$", name):
        return "学生公寓。"
    return {
        "图书馆": "校园图书馆。",
        "教学楼": "公共教学楼。",
        "学院楼": "教学科研楼。",
        "食堂": "校园餐厅。",
        "生活": "校园生活服务设施。",
        "体育": "体育场馆。",
    }.get(category, "校园建筑。")


# ---------------------------------------------------------------- buildings
def extract_buildings():
    nodes, ways, rels = load_layer("buildings.json")
    feats = []

    def add_feature(fid, tags, outer_rings, inner_rings):
        outers = []
        for ring in outer_rings:
            pts = [nodes[n] for n in ring if n in nodes]
            if len(pts) < 3:
                continue
            cx = sum(p[0] for p in pts) / len(pts)
            cy = sum(p[1] for p in pts) / len(pts)
            if not in_rect(cx, cy, CAMPUS_RECT):
                continue
            outers.append(pts)
        if not outers:
            return
        holes = []
        for ring in inner_rings:
            pts = [nodes[n] for n in ring if n in nodes]
            if len(pts) >= 3:
                holes.append(pts)
        feats.append({
            "fid": fid, "tags": tags, "outers": outers, "holes": holes,
        })

    for w in ways.values():
        tags = w.get("tags", {})
        if "building" not in tags:
            continue
        if tags.get("building") in SKIP_BUILDING_TYPES:
            continue
        add_feature("w%d" % w["id"], tags, [w.get("nodes", [])], [])

    for r in rels:
        tags = r.get("tags", {})
        if "building" not in tags:
            continue
        outer_ids = [m["ref"] for m in r.get("members", [])
                     if m.get("type") == "way" and m.get("role") in ("outer", "")]
        inner_ids = [m["ref"] for m in r.get("members", [])
                     if m.get("type") == "way" and m.get("role") == "inner"]
        outer_rings = assemble_rings(outer_ids, ways)
        inner_rings = assemble_rings(inner_ids, ways)
        if not outer_rings:
            continue
        # if a multipolygon has several disjoint outer rings, treat the largest
        # as the main building and emit the remaining rings as unnamed blocks
        outer_projected = []
        for ring in outer_rings:
            pts = [nodes[n] for n in ring if n in nodes]
            if len(pts) >= 3:
                outer_projected.append((poly_area_units([proj(*p) for p in pts]), ring))
        outer_projected.sort(key=lambda t: -t[0])
        add_feature("r%d" % r["id"], tags, [outer_projected[0][1]], inner_rings)
        for _, extra_ring in outer_projected[1:]:
            extra_tags = dict(tags)
            for k in ("name", "name:zh", "name:en", "alt_name", "old_name", "official_name"):
                extra_tags.pop(k, None)
            add_feature("r%d-part" % r["id"], extra_tags, [extra_ring], [])
    return feats


def build_buildings():
    feats = extract_buildings()

    buildings = []
    named_fp = {}
    generic = []
    used_slugs = set()

    for feat in sorted(feats, key=lambda f: f["fid"]):
        fid = feat["fid"]
        tags = feat["tags"]
        raw_name = clean_name(fid, tags)
        if raw_name and SKIP_NAME_RE.match(raw_name):
            raw_name = ""
        if not raw_name and fid in DORM_NAME_BY_FEATURE:
            raw_name = DORM_NAME_BY_FEATURE[fid]

        outers_scene = [proj_ring(r) for r in feat["outers"]]
        outers_scene = [p for p in outers_scene if len(p) >= 3]
        if not outers_scene:
            continue
        holes_scene = [proj_ring(r) for r in feat["holes"]]
        holes_scene = [h for h in holes_scene if len(h) >= 3]

        # primary polygon = largest ring; extras become generic footprints
        outers_scene.sort(key=lambda p: -poly_area_units(p))
        main_poly = outers_scene[0]
        extra_polys = outers_scene[1:]

        area = poly_area_m2(main_poly)
        if area < 20:
            continue
        anchor = poly_centroid(main_poly)
        minx, maxx, minz, maxz = bbox_of(main_poly)
        w = max(1.0, round(maxx - minx, 1))
        d = max(1.0, round(maxz - minz, 1))

        if raw_name:
            category = categorize(raw_name, tags)
            h = building_height(raw_name, category, tags, True)
            desc = generic_desc(raw_name, category)
            slug = SLUGS.get(raw_name)
            if not slug or slug in used_slugs:
                slug = "osm" + fid.lstrip("wr").replace("-part", "")
            used_slugs.add(slug)
            fp = {"poly": main_poly, "anchor": [anchor[0], anchor[1]]}
            if holes_scene:
                fp["holes"] = holes_scene
            named_fp[slug] = fp
            buildings.append({
                "id": slug,
                "name": raw_name,
                "category": category,
                "x": anchor[0],
                "z": anchor[1],
                "w": w,
                "d": d,
                "h": round(h, 1),
                "color": COLORS.get(category, "#d8cdb9"),
                "desc": desc,
                "parcel": False,
            })

        # unnamed features and extra rings -> background building layer
        if not raw_name or extra_polys:
            polys_to_add = extra_polys if raw_name else [main_poly] + extra_polys
            for poly in polys_to_add:
                if poly_area_m2(poly) < 20:
                    continue
                btype = tags.get("building", "yes")
                h = building_height("", "生活", tags, False)
                if btype in ("university", "college", "school"):
                    h = building_height("", "学院楼", tags, False)
                generic.append({
                    "x": poly_centroid(poly)[0],
                    "z": poly_centroid(poly)[1],
                    "area": round(poly_area_units(poly), 1),
                    "h": round(h, 1),
                    "ground": False,
                    "poly": poly,
                })
                if not raw_name and holes_scene:
                    generic[-1]["holes"] = holes_scene

    generic.sort(key=lambda g: -g["area"])
    return buildings, named_fp, generic


# ---------------------------------------------------------------- roads
HIGHWAY_WIDTH = {
    "trunk": 4.4, "trunk_link": 1.8,
    "primary": 3.6, "primary_link": 1.8,
    "secondary": 2.8, "secondary_link": 1.6,
    "tertiary": 2.4, "tertiary_link": 1.5,
    "residential": 1.8, "living_street": 1.6, "unclassified": 1.6,
    "service": 1.0,
    "pedestrian": 1.2,
    "cycleway": 0.85,
    "footway": 0.6, "path": 0.55, "steps": 0.5, "track": 0.8,
}
HIGHWAY_CLASS = {
    "trunk": "road", "trunk_link": "road",
    "primary": "road", "primary_link": "road",
    "secondary": "road", "secondary_link": "road",
    "tertiary": "road", "tertiary_link": "road",
    "residential": "road", "living_street": "road", "unclassified": "road",
    "service": "service",
    "cycleway": "cycle",
    "footway": "path", "path": "path", "steps": "path", "track": "path",
    "pedestrian": "path",
}
SKIP_HIGHWAY = {"construction", "proposed", "platform", "bus_stop", "elevator",
                "corridor", "raceway", "bridleway"}


def build_roads():
    nodes, ways, _ = load_layer("highways.json")
    roads = []
    for w in ways.values():
        tags = w.get("tags", {})
        hw = tags.get("highway")
        if not hw or hw in SKIP_HIGHWAY or hw not in HIGHWAY_WIDTH:
            continue
        if tags.get("area") == "yes":
            continue
        pts = [nodes[n] for n in w.get("nodes", []) if n in nodes]
        if len(pts) < 2:
            continue
        name = (tags.get("name") or "").strip()
        if name in PERIM_NAMES:
            rect = PERIM_RECT
        else:
            cx = sum(p[0] for p in pts) / len(pts)
            cy = sum(p[1] for p in pts) / len(pts)
            if not in_rect(cx, cy, CAMPUS_RECT):
                continue
            rect = CAMPUS_RECT
        pieces = clip_polyline_rect(pts, rect)
        for piece in pieces:
            scene_pts = []
            for lon, lat in piece:
                p = proj(lon, lat)
                if not scene_pts or scene_pts[-1] != list(p):
                    scene_pts.append([p[0], p[1]])
            if len(scene_pts) < 2:
                continue
            length = sum(
                math.hypot(scene_pts[i + 1][0] - scene_pts[i][0],
                           scene_pts[i + 1][1] - scene_pts[i][1])
                for i in range(len(scene_pts) - 1)
            )
            if length < 0.8:
                continue
            roads.append({
                "pts": scene_pts,
                "w": HIGHWAY_WIDTH[hw],
                "cls": HIGHWAY_CLASS[hw],
            })
    # main roads first so thin paths draw on top
    order = {"road": 0, "service": 1, "cycle": 2, "path": 3}
    roads.sort(key=lambda r: order.get(r["cls"], 9))
    return roads


# ---------------------------------------------------------------- lakes
def build_lakes():
    nodes, ways, rels = load_layer("water.json")
    rings = []
    for w in ways.values():
        tags = w.get("tags", {})
        if tags.get("natural") != "water":
            continue
        nds = w.get("nodes", [])
        if len(nds) < 4:
            continue
        if nds[0] != nds[-1]:
            continue
        pts = [nodes[n] for n in nds[:-1] if n in nodes]
        if len(pts) < 3:
            continue
        cx = sum(p[0] for p in pts) / len(pts)
        cy = sum(p[1] for p in pts) / len(pts)
        if not in_rect(cx, cy, CAMPUS_RECT):
            continue
        poly = proj_ring(pts)
        if len(poly) < 3:
            continue
        area = poly_area_m2(poly)
        if area < 150:
            continue
        name = (tags.get("name") or "").strip()
        for bad, good in MOJIBAKE_FIX.items():
            name = name.replace(bad, good)
        rings.append({"name": name, "poly": poly, "area": area})
    # Furong Lake (west basin first) then other water bodies by size
    def sort_key(l):
        return (0 if l["name"] == "芙蓉湖" else 1,
                0 if l["poly"][0][0] < 40 and l["name"] == "芙蓉湖" else 1,
                -l["area"])
    rings.sort(key=sort_key)
    lakes = []
    for l in rings:
        c = poly_centroid(l["poly"])
        # drop reservoirs/ponds far outside the campus on the west/north-west
        if c[0] < -100:
            continue
        entry = {"x": c[0], "z": c[1], "poly": l["poly"]}
        if l["name"]:
            entry["name"] = l["name"]
        lakes.append(entry)
    return lakes


# ---------------------------------------------------------------- sports fields
def build_fields():
    nodes, ways, rels = load_layer("leisure.json")
    rel_by_id = {r["id"]: r for r in rels}
    fields = []

    def rings_of(rel):
        outer_ids = [m["ref"] for m in rel.get("members", []) if m["type"] == "way" and m.get("role") == "outer"]
        inner_ids = [m["ref"] for m in rel.get("members", []) if m["type"] == "way" and m.get("role") == "inner"]
        outers, inners = [], []
        for ring in assemble_rings(outer_ids, ways):
            pts = [nodes[n] for n in ring if n in nodes]
            if len(pts) >= 3:
                outers.append(proj_ring(pts))
        for ring in assemble_rings(inner_ids, ways):
            pts = [nodes[n] for n in ring if n in nodes]
            if len(pts) >= 3:
                inners.append(proj_ring(pts))
        outers = [p for p in outers if len(p) >= 3]
        inners = [p for p in inners if len(p) >= 3]
        return outers, inners

    # 一期运动场 (track relation 20156847), 二期运动场 (20202374)
    for rel_id, name in ((20156847, "一期运动场"), (20202374, "二期运动场")):
        rel = rel_by_id.get(rel_id)
        if not rel:
            continue
        outers, inners = rings_of(rel)
        if not outers:
            continue
        outer = max(outers, key=poly_area_units)
        inner = max(inners, key=poly_area_units) if inners else None
        minx, maxx, minz, maxz = bbox_of(outer)
        c = poly_centroid(outer)
        fields.append({
            "name": name,
            "x": c[0], "z": c[1],
            "rx": round((maxx - minx) / 2, 1),
            "rz": round((maxz - minz) / 2, 1),
            "poly": outer,
            "inner": inner,
        })
    return fields


# ---------------------------------------------------------------- greens / vegetation
GREEN_KIND = {
    "wood": "forest",
    "scrub": "forest",
    "grassland": "grass",
    "heath": "grass",
    "forest": "forest",
    "orchard": "orchard",
    "flowerbed": "flower",
    "meadow": "grass",
    "village_green": "grass",
}


def build_greens():
    greens = []

    def add_ring(kind, ring, min_area):
        if len(ring) < 3:
            return
        cx = sum(p[0] for p in ring) / len(ring)
        cy = sum(p[1] for p in ring) / len(ring)
        if not in_rect(cx, cy, CAMPUS_RECT):
            return
        poly = proj_ring(ring)
        if len(poly) < 3:
            return
        area = poly_area_m2(poly)
        if area < min_area:
            return
        greens.append({"kind": kind, "poly": poly, "area": round(area)})

    nodes, ways, rels = load_layer("vegetation.json")
    for w in ways.values():
        tags = w.get("tags", {})
        natural = tags.get("natural")
        landuse = tags.get("landuse")
        kind = None
        if natural in GREEN_KIND:
            kind = GREEN_KIND[natural]
        elif landuse in GREEN_KIND:
            kind = GREEN_KIND[landuse]
        if not kind:
            continue
        nds = w.get("nodes", [])
        if len(nds) < 4 or nds[0] != nds[-1]:
            continue
        ring = [nodes[n] for n in nds[:-1] if n in nodes]
        add_ring(kind, ring, 35)

    nodes, ways, rels = load_layer("leisure.json")
    for w in ways.values():
        tags = w.get("tags", {})
        leisure = tags.get("leisure")
        if leisure not in ("garden", "golf_course", "park"):
            continue
        nds = w.get("nodes", [])
        if len(nds) < 4 or nds[0] != nds[-1]:
            continue
        ring = [nodes[n] for n in nds[:-1] if n in nodes]
        add_ring("garden" if leisure in ("garden", "park") else "grass", ring, 200)

    # larger forests first so overlapping smaller patches draw on top
    greens.sort(key=lambda g: -g["area"])
    return greens


# ---------------------------------------------------------------- sports courts
def build_courts():
    nodes, ways, _ = load_layer("leisure.json")
    land_nodes, land_ways, land_rels = load_layer("landuse.json")
    military = []
    for w in land_ways.values():
        tags = w.get("tags", {})
        if tags.get("landuse") == "military":
            pts = [land_nodes[n] for n in w.get("nodes", []) if n in land_nodes]
            if len(pts) >= 3:
                military.append(pts)
    for r in land_rels:
        if r.get("tags", {}).get("landuse") == "military":
            outer_ids = [m["ref"] for m in r.get("members", []) if m["type"] == "way" and m.get("role") == "outer"]
            for ring in assemble_rings(outer_ids, land_ways):
                pts = [land_nodes[n] for n in ring if n in land_nodes]
                if len(pts) >= 3:
                    military.append(pts)

    courts = []
    for w in ways.values():
        tags = w.get("tags", {})
        if tags.get("leisure") != "pitch":
            continue
        sport = (tags.get("sport") or "").split(";")[0]
        if sport not in ("basketball", "tennis", "volleyball", "soccer", "badminton"):
            continue
        nds = w.get("nodes", [])
        if len(nds) < 4 or nds[0] != nds[-1]:
            continue
        pts = [nodes[n] for n in nds[:-1] if n in nodes]
        if len(pts) < 3:
            continue
        cx = sum(p[0] for p in pts) / len(pts)
        cy = sum(p[1] for p in pts) / len(pts)
        if not in_rect(cx, cy, CAMPUS_RECT):
            continue
        if point_in_any(cx, cy, military):
            continue
        poly = proj_ring(pts)
        area = poly_area_m2(poly)
        if area < 150 or area > 3000:
            continue
        courts.append({"sport": sport, "poly": poly})
    return courts


# ---------------------------------------------------------------- underground (schematic)
def build_underground(named_fp):
    lib = named_fp.get("library", {})
    wx = named_fp.get("wenxuan", {})
    kl = named_fp.get("kunluan", {})
    anchor = lib.get("anchor", [19.2, 75.0])
    px, pz = anchor
    tunnels = []
    for other in (wx, kl):
        if other.get("anchor"):
            ox, oz = other["anchor"]
            tunnels.append({"x1": px, "z1": pz, "x2": ox, "z2": oz, "width": 0.5})
    return {
        "parking": {"x": px, "z": pz, "w": 16, "d": 12, "depth": 1.1},
        "tunnels": tunnels,
    }


# ---------------------------------------------------------------- main
def main():
    buildings, named_fp, generic = build_buildings()
    roads = build_roads()
    lakes = build_lakes()
    fields = build_fields()
    courts = build_courts()
    greens = build_greens()
    underground = build_underground(named_fp)

    print("named buildings", len(buildings))
    print("generic footprints", len(generic))
    print("roads", len(roads), "points", sum(len(r["pts"]) for r in roads))
    print("lakes", len(lakes), [(l.get("name", "?"), round(l["x"], 1), round(l["z"], 1)) for l in lakes[:4]])
    print("fields", [(f["name"], f["x"], f["z"], f["rx"], f["rz"]) for f in fields])
    print("courts", len(courts))
    print("greens", len(greens), "by kind",
          {k: sum(1 for g in greens if g["kind"] == k) for k in sorted(set(g["kind"] for g in greens))})

    js_data = (
        "window.CAMPUS = {\n  origin: "
        + json.dumps({"lon": ORIGIN_LON, "lat": ORIGIN_LAT, "scale": SCALE}, ensure_ascii=False)
        + ",\n  buildings: " + json.dumps(buildings, ensure_ascii=False, indent=2)
        + ",\n  roads: " + json.dumps(roads, ensure_ascii=False, separators=(",", ":"))
        + ",\n  lakes: " + json.dumps(lakes, ensure_ascii=False, separators=(",", ":"))
        + ",\n  fields: " + json.dumps(fields, ensure_ascii=False, separators=(",", ":"))
        + ",\n  courts: " + json.dumps(courts, ensure_ascii=False, separators=(",", ":"))
        + ",\n  greens: " + json.dumps(greens, ensure_ascii=False, separators=(",", ":"))
        + ",\n  underground: " + json.dumps(underground, ensure_ascii=False, separators=(",", ":"))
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
    print("extent x", min(p[0] for p in pts), max(p[0] for p in pts),
          "z", min(p[1] for p in pts), max(p[1] for p in pts))
    print("wrote data.js / named_footprints.js / footprints.js")


if __name__ == "__main__":
    main()
