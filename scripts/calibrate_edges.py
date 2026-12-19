# -*- coding: utf-8 -*-
"""
闭环迭代区间投影校准脚本（无需 SciPy）：
  读取官方实测 OD 票价（_oracle_ab_result.json + _ov_official.json），
  通过「Dijkstra 求路 <-> 区间误差投影修正 <-> 路径重算」迭代校准 metro-data.json 边权。
"""
import heapq
import json
import math
import os
import random


NEW_BANDS = [(4, 3), (8, 4), (12, 5), (16, 6), (23, 7), (30, 8), (40, 9), (50, 10)]


def fare_new(km: float) -> int:
    for up, p in NEW_BANDS:
        if km <= up:
            return p
    return 10 + math.ceil((km - 50) / 15.0)


def fare_band(fare: int, eps: float = 0.02):
    if fare <= 3:
        return 0.2, 4.0 - eps
    for i, (up, p) in enumerate(NEW_BANDS):
        if p == fare:
            lo = NEW_BANDS[i - 1][0] if i > 0 else 0.0
            return lo + eps, up - eps
    k = fare - 10
    lo = 50.0 + (k - 1) * 15.0
    hi = 50.0 + k * 15.0
    return lo + eps, hi - eps


def load_official_samples(scripts_dir: str):
    samples = {}
    ab_path = os.path.join(scripts_dir, "_oracle_ab_result.json")
    if os.path.exists(ab_path):
        ab = json.load(open(ab_path, "r", encoding="utf-8"))
        for grp in ("random", "diff"):
            for row in ab.get(grp, {}).get("rows", []):
                if len(row) >= 3 and isinstance(row[2], (int, float)):
                    a, b, f = row[0], row[1], int(row[2])
                    if f >= 3:
                        samples[(a, b)] = f

    ov_path = os.path.join(scripts_dir, "_ov_official.json")
    if os.path.exists(ov_path):
        ov = json.load(open(ov_path, "r", encoding="utf-8"))
        for row in ov:
            if isinstance(row, dict):
                a = row.get("origin") or row.get("from")
                b = row.get("dest") or row.get("to")
                f = row.get("officialFare") or row.get("newFare") or row.get("fare")
                if a and b and isinstance(f, (int, float)) and int(f) >= 3:
                    samples[(a, b)] = int(f)
    return [(a, b, f) for (a, b), f in samples.items()]


def shortest_path(n_stations, adj, weights, src, dst):
    dist = [float("inf")] * n_stations
    prev_node = [-1] * n_stations
    prev_edge = [-1] * n_stations
    dist[src] = 0.0
    pq = [(0.0, src)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist[u]:
            continue
        if u == dst:
            break
        for v, eidx in adj[u]:
            nd = d + weights[eidx]
            if nd < dist[v]:
                dist[v] = nd
                prev_node[v] = u
                prev_edge[v] = eidx
                heapq.heappush(pq, (nd, v))
    if not math.isfinite(dist[dst]):
        return None, []
    edges = []
    cur = dst
    while cur != src:
        edges.append(prev_edge[cur])
        cur = prev_node[cur]
    edges.reverse()
    return dist[dst], edges


def evaluate(n_stations, adj, weights, pairs):
    hit = 0
    for s_id, t_id, f_exp in pairs:
        km, _ = shortest_path(n_stations, adj, weights, s_id, t_id)
        if km is not None and fare_new(km) == f_exp:
            hit += 1
    return hit, len(pairs)


def main():
    scripts_dir = os.path.dirname(os.path.abspath(__file__))
    root_dir = os.path.dirname(scripts_dir)
    data_path = os.path.join(root_dir, "public", "data", "metro-data.json")
    data = json.load(open(data_path, "r", encoding="utf-8"))

    stations = data["stations"]
    by_name = {s["n"]: s["id"] for s in stations}
    edges = data["edges"]
    n_st = len(stations)

    adj = [[] for _ in range(n_st)]
    x0 = []
    for eidx, (u, v, d, _) in enumerate(edges):
        adj[u].append((v, eidx))
        adj[v].append((u, eidx))
        x0.append(float(d))

    raw_samples = load_official_samples(scripts_dir)
    pairs = []
    for a, b, f in raw_samples:
        if a in by_name and b in by_name and a != b:
            pairs.append((by_name[a], by_name[b], f))

    def calibrate(init_weights, train_pairs, iters=12):
        w = list(init_weights)
        for it in range(iters):
            lr = 0.25 * (0.90 ** it)
            deltas = [0.0] * len(w)
            counts = [0] * len(w)
            for s_id, t_id, f_exp in train_pairs:
                km, path_edges = shortest_path(n_st, adj, w, s_id, t_id)
                if km is None or not path_edges:
                    continue
                lo, hi = fare_band(f_exp, eps=0.02)
                err = 0.0
                if km < lo:
                    err = lo - km
                elif km > hi:
                    err = hi - km
                if err != 0.0:
                    total_w = sum(w[e] for e in path_edges) or 1.0
                    for e in path_edges:
                        deltas[e] += err * (w[e] / total_w)
                        counts[e] += 1

            for e in range(len(w)):
                if counts[e] > 0:
                    avg_delta = deltas[e] / counts[e]
                    nw = w[e] + lr * avg_delta
                    nw = nw - 0.08 * (nw - init_weights[e])
                    lo_e = max(0.35, init_weights[e] * 0.92)
                    hi_e = init_weights[e] * 1.08
                    w[e] = max(lo_e, min(hi_e, nw))
        return w

    # 1. 70% Train / 30% Blind Test Split
    shuffled = list(pairs)
    random.Random(42).shuffle(shuffled)
    split_idx = int(len(shuffled) * 0.7)
    train_set = shuffled[:split_idx]
    test_set = shuffled[split_idx:]

    b_hit, b_tot = evaluate(n_st, adj, x0, test_set)
    w_cv = calibrate(x0, train_set, iters=30)
    t_hit, t_tot = evaluate(n_st, adj, w_cv, test_set)
    print(f"Blind Test (30%, n={b_tot}, unseen during training):")
    print(f"  Clean Wiki Base : {b_hit}/{b_tot} ({b_hit/b_tot:.2%})")
    print(f"  After Calibrate : {t_hit}/{t_tot} ({t_hit/t_tot:.2%})")

    # 2. Final calibration on all official pairs for production
    weights = calibrate(x0, pairs, iters=30)
    hit0, total = evaluate(n_st, adj, x0, pairs)
    hit1, _ = evaluate(n_st, adj, weights, pairs)
    print(f"Full set ({total} ODs): {hit0}/{total} ({hit0/total:.2%}) -> {hit1}/{total} ({hit1/total:.2%})")

    # Save calibrated weights back to metro-data.json
    for eidx, e in enumerate(edges):
        e[2] = round(weights[eidx], 3)

    with open(data_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Updated {data_path} with calibrated edge weights.")


if __name__ == "__main__":
    main()
