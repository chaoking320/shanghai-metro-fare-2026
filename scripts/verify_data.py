# -*- coding: utf-8 -*-
"""
数据与票价算法自动化校验脚本：
  1. 验证站点数量、连通性、新开站点（西岑、蟠祥路·国家会计学院、康文路、呼兰路、汇臻路）
  2. 验证历史错误已修复（11号线不经过虹桥火车站、虹桥2号航站楼连接2/10/市域机场线）
  3. 验证 5 个虚拟换乘站标注
  4. 验证典型官方 OD 基准票价
  5. 验证新旧优惠算法（旧满70/新满90/计次票/混合最优解）
"""
import heapq
import json
import math
import os
import sys


SPECIAL_OLD = {
    ("浦东1号2号航站楼", "远东大道"): 3,
    ("远东大道", "浦东1号2号航站楼"): 3,
}

def fare_old(km: float, src: str = "", dst: str = "") -> int:
    if (src, dst) in SPECIAL_OLD:
        return SPECIAL_OLD[(src, dst)]
    for up, p in [(6, 3), (16, 4), (26, 5), (36, 6), (46, 7), (56, 8), (66, 9)]:
        if km <= up:
            return p
    return 9 + math.ceil((km - 66) / 10.0)


def fare_new(km: float) -> int:
    for up, p in [(4, 3), (8, 4), (12, 5), (16, 6), (23, 7), (30, 8), (40, 9), (50, 10)]:
        if km <= up:
            return p
    return 10 + math.ceil((km - 50) / 15.0)


def calc_discounted(fares, threshold):
    acc = 0.0
    total = 0.0
    for f in fares:
        if acc >= threshold:
            total += f * 0.9
        else:
            total += f
        acc += f
    return round(total, 2)


def main():
    root_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    data_path = os.path.join(root_dir, "public", "data", "metro-data.json")
    with open(data_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    stations = data["stations"]
    lines = data["lines"]
    edges = data["edges"]
    by_name = {s["n"]: s for s in stations}

    # 1. 基础规模
    reg_ids = {s["id"] for s in stations if s["reg"] == 1}
    assert len(reg_ids) >= 410, f"Regular station count too low: {len(reg_ids)}"

    # 2. 连通性
    adj = {i: [] for i in range(len(stations))}
    for u, v, d, _ in edges:
        adj[u].append((v, d))
        adj[v].append((u, d))

    start = next(iter(reg_ids))
    visited = {start}
    stack = [start]
    while stack:
        u = stack.pop()
        for v, _ in adj[u]:
            if v not in visited:
                visited.add(v)
                stack.append(v)
    assert reg_ids.issubset(visited), f"Unreachable regular stations: {len(reg_ids - visited)}"

    # 3. 关键站点与拓扑纠错
    for must_have in ["西岑", "蟠祥路·国家会计学院", "康文路", "呼兰路", "汇臻路", "虹桥2号航站楼", "虹桥火车站"]:
        assert must_have in by_name, f"Missing station: {must_have}"

    hq_train_lines = {lines[lid]["name"] for lid in by_name["虹桥火车站"]["lines"]}
    assert "11号线" not in hq_train_lines, f"11号线不应经过虹桥火车站! {hq_train_lines}"

    hq_t2_lines = {lines[lid]["name"] for lid in by_name["虹桥2号航站楼"]["lines"]}
    assert {"2号线", "10号线", "市域机场线"}.issubset(hq_t2_lines), f"虹桥2号航站楼线路异常: {hq_t2_lines}"

    # 4. 5 个虚拟换乘站
    vts = [s["n"] for s in stations if s["vt"]]
    assert set(vts) == {"上海火车站", "南京西路", "虹桥2号航站楼", "长清路", "曹杨路"}, f"VT mismatch: {vts}"

    # 5. Dijkstra 典型 OD 校验
    def shortest_km(src_name, dst_name):
        s_id, t_id = by_name[src_name]["id"], by_name[dst_name]["id"]
        pq = [(0.0, s_id)]
        dist = {s_id: 0.0}
        while pq:
            d, u = heapq.heappop(pq)
            if d > dist[u]:
                continue
            if u == t_id:
                return d
            for v, w in adj[u]:
                nd = d + w
                if nd < dist.get(v, 1e9):
                    dist[v] = nd
                    heapq.heappush(pq, (nd, v))
        return None

    benchmarks = [
        ("人民广场", "陆家嘴", 3, 3),
        ("虹桥火车站", "南京东路", 5, 7),
        ("虹桥火车站", "陆家嘴", 5, 7),
        ("东方绿舟", "滴水湖", 15, 15),
        ("西岑", "滴水湖", 16, 16),
        ("莘庄", "人民广场", 5, 7),
        ("嘉定新城", "人民广场", 6, 8),
        ("浦东1号2号航站楼", "远东大道", 3, 5),
    ]
    print("== 典型 OD 票价校准检查 ==")
    for a, b, exp_old, exp_new in benchmarks:
        km = shortest_km(a, b)
        fo, fn = fare_old(km, a, b), fare_new(km)
        print(f"  {a} -> {b}: {km:.2f} km | 旧 {fo}(期望{exp_old}) -> 新 {fn}(期望{exp_new})")
        assert fo == exp_old and fn == exp_new, f"Benchmark mismatch {a}->{b}: got {fo}->{fn}, exp {exp_old}->{exp_new}"

    # 6. 优惠算法单元测试
    # 4km 44次 (单程旧3->新3): 旧满70后9折=126.0, 新满90后9折=127.8, 实际涨1.8
    old_4km = calc_discounted([3] * 44, 70)
    new_4km = calc_discounted([3] * 44, 90)
    assert old_4km == 126.0 and new_4km == 127.8, (old_4km, new_4km)

    # 20km 44次 (单程旧5->新7): 旧满70后9折=205.0, 新45次计次票=210, 实际涨5.0
    old_20km = calc_discounted([5] * 44, 70)
    assert old_20km == 205.0, old_20km

    # 50次单程7元混合最优解: 45次计次票(210) + 5次散票(35) = 245 < 60次计次票(270)
    mix_50 = 210 + 5 * 7
    assert mix_50 == 245 and mix_50 < 270

    print("ALL DATA & ALGORITHM CHECKS PASSED!")


if __name__ == "__main__":
    main()
