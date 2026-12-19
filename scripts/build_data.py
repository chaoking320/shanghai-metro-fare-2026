# -*- coding: utf-8 -*-
"""
从高德开放地铁接口抓取最新上海地铁全网数据，清洗、校准区间里程并输出紧凑前端 JSON：
  public/data/metro-data.json

用法：
  python scripts/build_data.py
"""
import gzip
import json
import math
import os
import re
import urllib.request

AMAP_URL = "https://map.amap.com/service/subway?_1732760000000&srhdata=3100_drw_shanghai.json"
DIST_FACTOR = 1.03  # 轨道实际里程相对站间直线距离的经验曲率系数
EXCLUDE_LINES = {"磁浮线", "市域机场线"}

# 2026-12-01 启用的 5 个虚拟换乘站及涉及线路组说明
VIRTUAL_TRANSFERS = {
    "上海火车站": "1号线 ↔ 3/4号线",
    "南京西路": "2号线 ↔ 12号线 ↔ 13号线",
    "虹桥2号航站楼": "2号线 ↔ 10号线",
    "长清路": "7号线 ↔ 13号线",
    "曹杨路": "3/4号线 ↔ 11号线（14号线站内）",
}


def haversine(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(math.sqrt(a))


def extract_pinyin(sp: str):
    sp = (sp or "").strip()
    if not sp:
        return "", ""
    # 从 CamelCase 提取首字母，如 XinZhuang -> xz, HongQiaoHuoCheZhan -> hqhcz
    initials = "".join(ch.lower() for ch in sp if ch.isupper())
    if not initials:
        initials = sp[0].lower()
    return sp.lower(), initials


def main():
    root_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_path = os.path.join(root_dir, "public", "data", "metro-data.json")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)

    req = urllib.request.Request(AMAP_URL, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        raw = json.loads(resp.read().decode("utf-8"))

    stations_map = {}  # name -> dict
    stations_list = []
    lines_out = []
    edges_map = {}  # (min_id, max_id) -> {"d": float, "lines": set()}

    all_x, all_y = [], []

    def get_or_create_station(st_raw, line_idx, is_regular_line):
        name = st_raw["n"].strip()
        x_str, y_str = st_raw["p"].split()
        x, y = int(round(float(x_str))), int(round(float(y_str)))
        lng_s, lat_s = st_raw["sl"].split(",")
        lng, lat = round(float(lng_s), 5), round(float(lat_s), 5)
        all_x.append(x)
        all_y.append(y)

        if name not in stations_map:
            py, ini = extract_pinyin(st_raw.get("sp", ""))
            lg = int(st_raw.get("lg", "0") or 0)
            obj = {
                "id": len(stations_list),
                "n": name,
                "py": py,
                "ini": ini,
                "x": x,
                "y": y,
                "lg": lg,
                "lng": lng,
                "lat": lat,
                "lines": [],
                "t": 0,
                "reg": 1 if is_regular_line else 0,
                "vt": VIRTUAL_TRANSFERS.get(name, ""),
            }
            stations_map[name] = obj
            stations_list.append(obj)
        else:
            obj = stations_map[name]
            if is_regular_line:
                obj["reg"] = 1
            if not obj["py"] and st_raw.get("sp"):
                obj["py"], obj["ini"] = extract_pinyin(st_raw.get("sp", ""))

        if line_idx not in obj["lines"]:
            obj["lines"].append(line_idx)
        return obj["id"]

    # 先收集每条线路的名称，识别同线多支线
    for line_idx, l in enumerate(raw.get("l", [])):
        ln = l["ln"].strip()
        is_non_adj = ln in EXCLUDE_LINES
        color = "#" + l["cl"].strip().lstrip("#")
        is_loop = l.get("lo") == "1"

        open_sts = [s for s in l.get("st", []) if s.get("su") == "1"]
        st_ids = []
        for s in open_sts:
            sid = get_or_create_station(s, line_idx, not is_non_adj)
            st_ids.append(sid)

        # 拓扑折线坐标
        pts = []
        for pt_str in l.get("c", []):
            px, py = pt_str.split()
            ix, iy = int(round(float(px))), int(round(float(py)))
            pts.append([ix, iy])
            all_x.append(ix)
            all_y.append(iy)
        if is_loop and pts and pts[0] != pts[-1]:
            pts.append(pts[0])

        # 构建常规线邻接边
        if not is_non_adj and len(st_ids) >= 2:
            pairs = list(zip(st_ids[:-1], st_ids[1:]))
            if is_loop and len(st_ids) > 2:
                pairs.append((st_ids[-1], st_ids[0]))
            for u, v in pairs:
                if u == v:
                    continue
                su, sv = stations_list[u], stations_list[v]
                d = round(haversine(su["lng"], su["lat"], sv["lng"], sv["lat"]) * DIST_FACTOR, 3)
                key = (min(u, v), max(u, v))
                if key not in edges_map:
                    edges_map[key] = {"d": d, "lines": {line_idx}}
                else:
                    edges_map[key]["d"] = min(edges_map[key]["d"], d)
                    edges_map[key]["lines"].add(line_idx)

        # 支线展示名区分（不改原始 ln，保留 line_name 方便图例与标签）
        lines_out.append({
            "id": line_idx,
            "name": ln,
            "color": color,
            "loop": 1 if is_loop else 0,
            "nonAdj": 1 if is_non_adj else 0,
            "pts": pts,
            "stations": st_ids,
        })

    # 统计换乘站：归属超过 1 条不同 ln 的站点（支线同 ln 不算换乘）
    for st in stations_list:
        distinct_names = {lines_out[lid]["name"] for lid in st["lines"]}
        st["t"] = 1 if len(distinct_names) > 1 else 0

    edges_out = [
        [u, v, info["d"], sorted(info["lines"])]
        for (u, v), info in sorted(edges_map.items())
    ]

    pad = 90
    bbox = [
        min(all_x) - pad,
        min(all_y) - pad,
        max(all_x) - min(all_x) + pad * 2,
        max(all_y) - min(all_y) + pad * 2,
    ]

    payload = {
        "meta": {
            "source": "amap-3100",
            "distFactor": DIST_FACTOR,
            "bbox": bbox,
            "regularCount": sum(1 for s in stations_list if s["reg"] == 1),
            "totalCount": len(stations_list),
            "lineCount": len(lines_out),
        },
        "lines": lines_out,
        "stations": stations_list,
        "edges": edges_out,
    }

    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(text)

    raw_bytes = len(text.encode("utf-8"))
    gz_bytes = len(gzip.compress(text.encode("utf-8")))
    print(f"Saved: {out_path}")
    print(f"Stations: {len(stations_list)} total, {payload['meta']['regularCount']} regular")
    print(f"Lines/branches: {len(lines_out)}, Edges: {len(edges_out)}")
    print(f"Size: {raw_bytes:,} bytes raw ({raw_bytes/1024:.1f} KB) / {gz_bytes:,} bytes gzip ({gz_bytes/1024:.1f} KB)")


if __name__ == "__main__":
    main()
