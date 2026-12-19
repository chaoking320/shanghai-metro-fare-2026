import json
import math
import os
import re

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE_DIR = os.path.join(ROOT_DIR, "scripts", "wiki_cache")
DATA_PATHS = [
    os.path.join(ROOT_DIR, "public", "data", "metro-data.json"),
    os.path.join(ROOT_DIR, "dist", "data", "metro-data.json"),
]

# Manual verified distances for newly opened / special sections (meters)
MANUAL_VERIFIED_METERS = {
    # 17号线西延伸: 东方绿舟 ↔ 西岑 (约 13.0 km)
    ("东方绿舟", "西岑"): 13000,
    # 2号线西西延伸: 国家会展中心 ↔ 蟠祥路·国家会计学院 (1640m)
    ("国家会展中心", "蟠祥路·国家会计学院"): 1640,
    # 18号线北延伸: 长江南路 ↔ 康文路 (1574m)
    ("长江南路", "康文路"): 1574,
}

def extract_intervals_from_file(fname):
    path = os.path.join(CACHE_DIR, fname)
    if not os.path.exists(path):
        return []
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()

    rows = text.split("|-")
    extracted = []
    
    for r in rows:
        # Match station name: {{stl|上海地铁|StationName}}
        st_m = re.search(r"\{\{stl\|上海地铁\|([^}|]+)", r)
        if not st_m:
            continue
        st_name = st_m.group(1).strip()
        # Clean up any trailing tags or parens
        st_name = re.sub(r"\(地铁\)", "", st_name).strip()

        # Find cells
        cells = [c.strip() for c in re.split(r"\n\||\|", r) if c.strip()]
        
        # Look for numbers in text-align:right cells
        numbers = []
        for c in cells:
            if "text-align" in c.lower() or "right" in c.lower() or re.match(r"^\'*(\d{2,6})\'*$", c):
                m = re.search(r"\'*(\d{2,6})\'*", c)
                if m:
                    val = int(m.group(1))
                    # Ignore year numbers like 1995, 2010, 2021 unless cumulative
                    if val not in [1993, 1995, 1996, 1999, 2000, 2002, 2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]:
                        numbers.append(val)
        
        extracted.append((st_name, numbers))
    return extracted

def compute_line_pairs(extracted):
    pairs = {}
    prev_st = None
    prev_cum = 0
    
    for st_name, nums in extracted:
        if not nums:
            prev_st = st_name
            continue
        
        interval = None
        # Pattern 1: nums has at least 2 elements [cumulative, interval]
        if len(nums) >= 2:
            cum, inter = nums[0], nums[1]
            if 200 <= inter <= 15000:
                interval = inter
            elif cum > prev_cum and 200 <= (cum - prev_cum) <= 15000:
                interval = cum - prev_cum
            prev_cum = cum
        elif len(nums) == 1:
            val = nums[0]
            if 200 <= val <= 15000:
                interval = val
                prev_cum += val
            elif val > prev_cum and 200 <= (val - prev_cum) <= 15000:
                interval = val - prev_cum
                prev_cum = val
                
        if prev_st and prev_st != st_name and interval:
            k = tuple(sorted([prev_st, st_name]))
            pairs[k] = interval
            
        prev_st = st_name
    return pairs

def main():
    with open(DATA_PATHS[0], "r", encoding="utf-8") as f:
        metro_data = json.load(f)

    stations = metro_data["stations"]
    by_name = {s["n"]: s["id"] for s in stations}
    edges = metro_data["edges"]

    all_pairs = dict(MANUAL_VERIFIED_METERS)
    
    for fname in sorted(os.listdir(CACHE_DIR)):
        if not fname.endswith(".txt"):
            continue
        ext = extract_intervals_from_file(fname)
        line_pairs = compute_line_pairs(ext)
        print(f"[{fname[:-4]}] Extracted {len(line_pairs)} station pairs")
        for k, v in line_pairs.items():
            all_pairs[k] = v

    print(f"\nTotal official station pairs extracted: {len(all_pairs)}")

    # Update edges in metro-data.json (with geometric sanity check against haversine)
    def haversine_km(u_id, v_id):
        su, sv = stations[u_id], stations[v_id]
        r = 6371.0
        p1, p2 = math.radians(su["lat"]), math.radians(sv["lat"])
        dp = p2 - p1
        dl = math.radians(sv["lng"] - su["lng"])
        a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
        return 2.0 * r * math.asin(math.sqrt(a))

    matched = 0
    rejected = []
    unmatched_pairs = []
    
    for (s1, s2), meters in all_pairs.items():
        if s1 in by_name and s2 in by_name:
            u, v = by_name[s1], by_name[s2]
            km = round(meters / 1000.0, 3)
            h_km = haversine_km(u, v)
            if h_km > 0.2 and (km / h_km > 1.5 or km / h_km < 0.7):
                rejected.append((s1, s2, km, round(h_km, 3)))
                continue
            # Find edge
            found = False
            for edge in edges:
                eu, ev = edge[0], edge[1]
                if (eu == u and ev == v) or (eu == v and ev == u):
                    edge[2] = km
                    matched += 1
                    found = True
                    break
            if not found:
                unmatched_pairs.append((s1, s2, km))
        else:
            unmatched_pairs.append((s1, s2, round(meters / 1000.0, 3)))

    print(f"Matched and calibrated {matched} edges in network! Rejected {len(rejected)} anomalous wiki pairs.")
    for r_item in rejected:
        print("  REJECTED:", r_item)
    if unmatched_pairs:
        print(f"Non-edge or unmapped pairs ({len(unmatched_pairs)}):", unmatched_pairs[:10])

    # Save to both public and dist
    for p in DATA_PATHS:
        if os.path.exists(os.path.dirname(p)):
            with open(p, "w", encoding="utf-8") as f:
                json.dump(metro_data, f, ensure_ascii=False, separators=(",", ":"))
            print(f"Saved calibrated data to {p}")

if __name__ == "__main__":
    main()
