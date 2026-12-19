# -*- coding: utf-8 -*-
"""
将官方全量抓取结果打包为极简二进制上三角票价矩阵 `public/data/fare-matrix.bin`

数据结构设计：
  - 基于 `public/data/metro-data.json` 的站点索引 id（0 .. N-1，当前 N = 418）
  - 仅存储 i < j 的上三角矩阵，总长度 = N * (N - 1) // 2 = 87,153 字节（Uint8Array）
  - 线性下标公式：idx(i, j) = i * N - i * (i + 1) // 2 + (j - i - 1)
  - 字节值含义：0 表示未收录（前端兜底走里程公式），3..15 表示官方核准新方案票价（元）
"""
import json
import os

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT_DIR, "public", "data")
SCRIPTS_DIR = os.path.join(ROOT_DIR, "scripts")

METRO_DATA_FILE = os.path.join(DATA_DIR, "metro-data.json")
RAW_OUT_FILE = os.path.join(SCRIPTS_DIR, "official_fares_raw.jsonl")
OUT_BIN_FILE = os.path.join(DATA_DIR, "fare-matrix.bin")

SEED_CACHE_FILES = [
    os.path.join(DATA_DIR, "verified_overrides.json"),
    os.path.join(DATA_DIR, "verified_od_cache.json"),
    os.path.join(SCRIPTS_DIR, "local_audit_data", "local_audit_cache.json"),
]


def pair_index(i, j, n):
    if i > j:
        i, j = j, i
    return i * n - (i * (i + 1)) // 2 + (j - i - 1)


def main():
    with open(METRO_DATA_FILE, "r", encoding="utf-8") as f:
        metro_data = json.load(f)

    stations = metro_data["stations"]
    n = len(stations)
    name_to_id = {st["n"]: st["id"] for st in stations}
    total_pairs = n * (n - 1) // 2
    matrix = bytearray(total_pairs)

    def set_fare(a, b, fare):
        if a not in name_to_id or b not in name_to_id or a == b:
            return
        if not (3 <= fare <= 20):
            return
        idx = pair_index(name_to_id[a], name_to_id[b], n)
        matrix[idx] = fare

    # 1. 先加载种子缓存
    for fp in SEED_CACHE_FILES:
        if not os.path.exists(fp):
            continue
        with open(fp, "r", encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            continue
        for k, v in data.items():
            if k.startswith("_"):
                continue
            sep = ":" if ":" in k else ("->" if "->" in k else ("|" if "|" in k else None))
            if not sep:
                continue
            a, b = [x.strip() for x in k.split(sep, 1)]
            fare = None
            if isinstance(v, (int, float)):
                fare = int(v)
            elif isinstance(v, dict):
                raw_fare = v.get("newFare") if v.get("newFare") is not None else v.get("new_fare")
                if raw_fare is None:
                    raw_fare = v.get("official_new")
                if isinstance(raw_fare, (int, float)):
                    fare = int(raw_fare)
            if fare is not None:
                set_fare(a, b, fare)

    # 2. 用全量抓取的 JSONL 覆盖（最新官方抓取值优先）
    if os.path.exists(RAW_OUT_FILE):
        with open(RAW_OUT_FILE, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                    a, b, fare = rec.get("a"), rec.get("b"), rec.get("new")
                    if a and b and isinstance(fare, int):
                        set_fare(a, b, fare)
                except json.JSONDecodeError:
                    continue

    with open(OUT_BIN_FILE, "wb") as f:
        f.write(matrix)

    filled = sum(1 for x in matrix if x > 0)
    print(f"Packed {OUT_BIN_FILE}: {len(matrix)} bytes, filled {filled}/{total_pairs} ({filled/total_pairs*100:.2f}%)")


if __name__ == "__main__":
    main()
