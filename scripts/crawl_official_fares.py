# -*- coding: utf-8 -*-
"""
上海地铁 2026 官方全量站对新票价爬虫（断点续传 + 限流退避）

特性：
  1. 以 `public/data/metro-data.json` 的 418 站（415 个常规站）为基准，自动映射官方站码；
  2. 自动导入本地已有缓存（verified_overrides.json / verified_od_cache.json / local_audit_cache.json）
     与已抓取的 `scripts/official_fares_raw.jsonl`，跳过已完成的无向站对；
  3. 默认每次请求间隔 1.5s（带轻微抖动），遇到限流/HTTP异常/超时自动退避（默认 5s 起步，连续失败指数退避）；
  4. 每抓 1 对立即 flush 追加写入 JSONL，支持随时中断与断点续传。

用法：
  python3 scripts/crawl_official_fares.py --dry-run
  python3 scripts/crawl_official_fares.py --limit 5
  python3 scripts/crawl_official_fares.py --delay 1.5 --backoff 5.0
"""
import argparse
import datetime
import json
import os
import random
import time
import urllib.error
import urllib.request

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT_DIR, "public", "data")
SCRIPTS_DIR = os.path.join(ROOT_DIR, "scripts")

METRO_DATA_FILE = os.path.join(DATA_DIR, "metro-data.json")
SHMETRO_STATIONS_FILE = os.path.join(SCRIPTS_DIR, "local_audit_data", "shmetro_stations.json")
RAW_OUT_FILE = os.path.join(SCRIPTS_DIR, "official_fares_raw.jsonl")

SEED_CACHE_FILES = [
    os.path.join(DATA_DIR, "verified_overrides.json"),
    os.path.join(DATA_DIR, "verified_od_cache.json"),
    os.path.join(SCRIPTS_DIR, "local_audit_data", "local_audit_cache.json"),
]

# 站名别名与浦江线站码补全（metro-data.json -> shmetro 官方编码）
STATION_ALIASES = {
    "浦东南路(原东昌路)": "浦东南路",
    "国家会展中心(2号线)": "国家会展中心",
    "国家会展中心(17号线)": "国家会展中心",
}
EXTRA_CODES = {
    "三鲁公路": "4102",
    "闵瑞路": "4103",
    "浦航路": "4104",
    "东城一路": "4105",
    "汇臻路": "4106",
}

API_URL = "https://m.shmetro.com/interface/plantrip/pt.aspx"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    "Referer": "https://service.shmetro.com/cphc/index.htm",
}


def load_station_code_map(metro_data):
    with open(SHMETRO_STATIONS_FILE, "r", encoding="utf-8") as f:
        raw_codes = json.load(f)

    code_map = {}
    unmapped = []
    for st in metro_data["stations"]:
        name = st["n"]
        if st.get("reg") == 0:
            # 市域机场线等特殊站不计入常规地铁次卡/普通票价矩阵
            continue
        lookup = STATION_ALIASES.get(name, name)
        code = raw_codes.get(lookup) or EXTRA_CODES.get(lookup)
        if code:
            code_map[name] = code
        else:
            unmapped.append(name)
    return code_map, unmapped


def load_completed_pairs():
    """从已有缓存文件与 JSONL 输出中恢复已完成的无向站对。"""
    done = {}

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
            if not a or not b or a == b:
                continue
            fare = None
            if isinstance(v, (int, float)):
                fare = int(v)
            elif isinstance(v, dict):
                raw_fare = v.get("newFare") if v.get("newFare") is not None else v.get("new_fare")
                if raw_fare is None:
                    raw_fare = v.get("official_new")
                if isinstance(raw_fare, (int, float)):
                    fare = int(raw_fare)
            if fare is not None and 3 <= fare <= 20:
                pair = tuple(sorted((a, b)))
                done.setdefault(pair, fare)

    if os.path.exists(RAW_OUT_FILE):
        with open(RAW_OUT_FILE, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                    a, b, fare = rec.get("a"), rec.get("b"), rec.get("new")
                    if a and b and a != b and isinstance(fare, int) and 3 <= fare <= 20:
                        done[tuple(sorted((a, b)))] = fare
                except json.JSONDecodeError:
                    continue

    return done


def fetch_official_fare(start_code, end_code, timeout=12):
    qs = f"func=plantrip&startId={start_code}&endId={end_code}&planTime=09:00&week=1&ticket=oneCard&type=0"
    url = f"{API_URL}?{qs}"
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        status = getattr(resp, "status", 200)
        if status == 429 or status >= 500:
            raise urllib.error.HTTPError(url, status, f"HTTP {status}", resp.headers, None)
        body = resp.read().decode("utf-8", errors="replace")
    data = json.loads(body)
    if not isinstance(data, dict):
        raise ValueError(f"Unexpected JSON type {type(data).__name__}: {data!r}")
    paths = data.get("pathList") or []
    if not paths:
        return None
    price = paths[0].get("price")
    if price is None:
        return None
    return int(round(float(price)))


def main():
    parser = argparse.ArgumentParser(description="Crawl all Shanghai Metro official OD fares")
    parser.add_argument("--delay", type=float, default=1.5, help="Base delay in seconds between requests (default: 1.5)")
    parser.add_argument("--backoff", type=float, default=5.0, help="Base backoff in seconds on rate limit/error (default: 5.0)")
    parser.add_argument("--max-retries", type=int, default=3, help="Max attempts per pair before logging to failed file and skipping (0 = infinite)")
    parser.add_argument("--limit", type=int, default=0, help="Stop after N new requests (0 = unlimited)")
    parser.add_argument("--shard", type=str, default="", help="Shard spec like 0/2 or 1/2")
    parser.add_argument("--reverse", action="store_true", help="Iterate todo list from tail to head")
    parser.add_argument("--out", type=str, default="", help="Custom output jsonl path")
    parser.add_argument("--failed-out", type=str, default="", help="Custom failed pairs jsonl path (default: <out>_failed.jsonl)")
    parser.add_argument("--dry-run", action="store_true", help="Only inspect mapping and remaining count")
    args = parser.parse_args()

    out_file = os.path.abspath(args.out) if args.out else RAW_OUT_FILE
    if args.failed_out:
        failed_file = os.path.abspath(args.failed_out)
    else:
        base, ext = os.path.splitext(out_file)
        failed_file = f"{base}_failed{ext or '.jsonl'}"

    with open(METRO_DATA_FILE, "r", encoding="utf-8") as f:
        metro_data = json.load(f)

    code_map, unmapped = load_station_code_map(metro_data)
    if unmapped:
        print(f"[WARN] Unmapped regular stations ({len(unmapped)}): {unmapped}")

    stations = [st["n"] for st in metro_data["stations"] if st["n"] in code_map]
    done = load_completed_pairs()
    if out_file != RAW_OUT_FILE and os.path.exists(out_file):
        with open(out_file, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                    a, b, fare = rec.get("a"), rec.get("b"), rec.get("new")
                    if a and b and a != b and isinstance(fare, int) and 3 <= fare <= 20:
                        done[tuple(sorted((a, b)))] = fare
                except json.JSONDecodeError:
                    continue

    all_pairs = []
    n = len(stations)
    for i in range(n):
        for j in range(i + 1, n):
            all_pairs.append((stations[i], stations[j]))

    if args.reverse:
        all_pairs.reverse()
    if args.shard:
        idx_s, total_s = [int(x) for x in args.shard.split("/", 1)]
        all_pairs = [item for idx, item in enumerate(all_pairs) if idx % total_s == idx_s]

    todo = [
        (a, b) for (a, b) in all_pairs
        if tuple(sorted((a, b))) not in done
    ]

    total_pairs = n * (n - 1) // 2
    est_hours = len(todo) * args.delay / 3600.0
    print(f"[INFO] Mapped regular stations: {n}, Total pairs: {total_pairs}")
    print(f"[INFO] Already cached pairs: {len(done)}, Remaining todo: {len(todo)}")
    print(f"[INFO] Estimated time at {args.delay:.2f}s/req: {est_hours:.1f} hours ({est_hours/24:.2f} days)")

    if args.dry_run:
        return

    os.makedirs(os.path.dirname(out_file), exist_ok=True)
    os.makedirs(os.path.dirname(failed_file), exist_ok=True)
    consecutive_errors = 0
    processed = 0
    failed_count = 0
    start_ts = time.time()

    with open(out_file, "a", encoding="utf-8") as out_f, open(failed_file, "a", encoding="utf-8") as fail_f:
        for a, b in todo:
            if args.limit > 0 and processed >= args.limit:
                print(f"[INFO] Reached --limit {args.limit}, stopping cleanly.")
                break

            ca, cb = code_map[a], code_map[b]
            if ca == cb:
                # 同一物理枢纽不同线别名（如 国家会展中心 2号线 vs 17号线）
                continue

            attempt = 0
            last_err = ""
            saved = False
            while True:
                attempt += 1
                # 偶数次尝试自动反向查询 (endId -> startId)，规避官网部分站对单向 404/500 的 bug
                use_reverse = (attempt % 2 == 0)
                q_from, q_to = (cb, ca) if use_reverse else (ca, cb)
                dir_tag = "REV" if use_reverse else "FWD"
                try:
                    fare = fetch_official_fare(q_from, q_to)
                    consecutive_errors = 0
                    if fare is not None:
                        rec = {
                            "a": a,
                            "b": b,
                            "new": fare,
                            "ts": datetime.datetime.now().isoformat(timespec="seconds"),
                        }
                        if use_reverse:
                            rec["rev"] = True
                        out_f.write(json.dumps(rec, ensure_ascii=False) + "\n")
                        out_f.flush()
                        saved = True
                        processed += 1
                        break
                    else:
                        last_err = f"Empty pathList ({dir_tag})"
                        print(f"[WARN] {last_err} for {a}({q_from}) -> {b}({q_to}) (attempt {attempt})")
                except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError, ValueError, TypeError) as e:
                    consecutive_errors += 1
                    last_err = f"{type(e).__name__}: {e} ({dir_tag})"

                if args.max_retries > 0 and attempt >= args.max_retries:
                    fail_rec = {
                        "a": a,
                        "b": b,
                        "ca": ca,
                        "cb": cb,
                        "attempts": attempt,
                        "error": last_err,
                        "ts": datetime.datetime.now().isoformat(timespec="seconds"),
                    }
                    fail_f.write(json.dumps(fail_rec, ensure_ascii=False) + "\n")
                    fail_f.flush()
                    failed_count += 1
                    processed += 1
                    print(f"[SKIP/FAIL] {a}->{b} failed after {attempt} attempts ({last_err}); logged to {os.path.basename(failed_file)}")
                    break

                wait_s = min(60.0, args.backoff * (2 ** min(attempt - 1, 3)))
                print(f"[RATE/ERR] {a}->{b} [{dir_tag}] failed ({last_err}); sleeping {wait_s:.1f}s (attempt={attempt}/{args.max_retries or 'inf'}, streak={consecutive_errors})")
                time.sleep(wait_s)

            if processed % 100 == 0:
                elapsed = time.time() - start_ts
                rate = processed / elapsed if elapsed > 0 else 0
                eta_h = (len(todo) - processed) / rate / 3600.0 if rate > 0 else 0
                print(f"[PROGRESS] {processed}/{len(todo)} (fail={failed_count}) | {rate:.2f} req/s | ETA {eta_h:.1f}h")

            # 基准间隔 + ±0.15s 抖动
            jitter = random.uniform(-0.15, 0.15)
            time.sleep(max(0.5, args.delay + jitter))


if __name__ == "__main__":
    main()
