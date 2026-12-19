/**
 * 全网最短路径（Dijkstra）与行程拆解引擎
 */
import { calcNewFare, calcOldFare } from './fareEngine.js';

export class MetroRouter {
  constructor(data) {
    this.data = data;
    this.stations = data.stations;
    this.lines = data.lines;
    this.adj = new Array(this.stations.length).fill(null).map(() => []);
    this.overrides = new Map();
    this.fareMatrix = null;

    for (const [u, v, d, lineIds] of data.edges) {
      this.adj[u].push({ to: v, d, lineIds });
      this.adj[v].push({ to: u, d, lineIds });
    }
  }

  /**
   * 加载全量上三角官方新票价矩阵（Uint8Array，0 表示未收录，3..20 表示官方新票价）
   */
  setFareMatrix(uint8Array) {
    if (uint8Array instanceof Uint8Array && uint8Array.length > 0) {
      this.fareMatrix = uint8Array;
    }
  }

  getMatrixFare(u, v) {
    if (!this.fareMatrix || u === v) return 0;
    const n = this.stations.length;
    const i = u < v ? u : v;
    const j = u < v ? v : u;
    const idx = i * n - ((i * (i + 1)) >> 1) + (j - i - 1);
    return idx >= 0 && idx < this.fareMatrix.length ? this.fareMatrix[idx] : 0;
  }

  /**
   * 动态合并官方真值/特惠兜底字典（支持 CMS 运行时后台热更新 + 本地静态兜底）
   */
  setOverrides(obj) {
    if (!obj || typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      if (k.startsWith('_')) continue;
      const norm = typeof v === 'number' ? { newFare: v } : (v && typeof v === 'object' ? v : null);
      if (!norm) continue;
      this.overrides.set(k, norm);
      if (k.includes(':')) {
        this.overrides.set(k.replace(':', '->'), norm);
      } else if (k.includes('->')) {
        this.overrides.set(k.replace('->', ':'), norm);
      }
    }
  }

  /**
   * 单源全网最短路径（415 站 < 2ms），用于同时支撑：
   *  1) 全网涨跌热力雷达 / 票价圈层
   *  2) 任意起终点路线还原
   */
  computeAllFrom(originId) {
    const n = this.stations.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const visited = new Uint8Array(n);

    dist[originId] = 0;
    // 简单二叉堆
    const heap = [[0, originId]];

    while (heap.length > 0) {
      const [d, u] = heapPop(heap);
      if (visited[u]) continue;
      visited[u] = 1;

      const neighbors = this.adj[u];
      for (let i = 0; i < neighbors.length; i++) {
        const { to, d: w } = neighbors[i];
        const nd = d + w;
        if (nd < dist[to]) {
          dist[to] = nd;
          prev[to] = u;
          heapPush(heap, [nd, to]);
        }
      }
    }

    const oldFares = new Int16Array(n);
    const newFares = new Int16Array(n);
    const diffs = new Int16Array(n);
    const summary = { same: 0, plus1: 0, plus2: 0, plus3: 0, maxNew: 0, maxKm: 0 };

    const originName = this.stations[originId]?.n;

    for (let i = 0; i < n; i++) {
      if (i === originId || !Number.isFinite(dist[i]) || this.stations[i].reg === 0) {
        oldFares[i] = 0;
        newFares[i] = 0;
        diffs[i] = 0;
        continue;
      }
      const km = dist[i];
      const destName = this.stations[i]?.n;
      const key = `${originName}:${destName}`;
      const revKey = `${destName}:${originName}`;
      const ovr = this.overrides.get(key) || this.overrides.get(revKey);

      const fo = (ovr && typeof ovr.oldFare === 'number') ? ovr.oldFare : calcOldFare(km);
      const matrixFare = this.getMatrixFare(originId, i);
      const fn = (ovr && typeof ovr.newFare === 'number')
        ? ovr.newFare
        : (matrixFare > 0 ? matrixFare : calcNewFare(km));
      const df = fn - fo;
      oldFares[i] = fo;
      newFares[i] = fn;
      diffs[i] = df;

      if (fn > summary.maxNew) summary.maxNew = fn;
      if (km > summary.maxKm) summary.maxKm = km;
      if (df <= 0) summary.same++;
      else if (df === 1) summary.plus1++;
      else if (df === 2) summary.plus2++;
      else summary.plus3++;
    }

    return { originId, dist, prev, oldFares, newFares, diffs, summary };
  }

  /**
   * 还原起终点完整站点序列、换乘段与虚拟换乘红利
   */
  reconstructRoute(originId, destId, djk) {
    if (!djk || originId === destId || !Number.isFinite(djk.dist[destId])) {
      return null;
    }

    const path = [];
    let cur = destId;
    while (cur !== -1) {
      path.push(cur);
      if (cur === originId) break;
      cur = djk.prev[cur];
    }
    path.reverse();
    if (path[0] !== originId) return null;

    // 边对应的线路集合
    const edgeLines = [];
    for (let i = 0; i < path.length - 1; i++) {
      const u = path[i];
      const v = path[i + 1];
      const nb = this.adj[u].find((e) => e.to === v);
      edgeLines.push(nb ? nb.lineIds : []);
    }

    // 贪心最长同线合并，避免换乘站误报多余换乘
    const segments = [];
    let idx = 0;
    while (idx < edgeLines.length) {
      let candidates = [...edgeLines[idx]];
      let endIdx = idx + 1;
      while (endIdx < edgeLines.length) {
        const nextSet = edgeLines[endIdx];
        const inter = candidates.filter((lid) =>
          nextSet.some((nl) => this.lines[nl].name === this.lines[lid].name)
        );
        if (inter.length === 0) break;
        candidates = inter;
        endIdx++;
      }
      const chosenLineId = candidates[0];
      segments.push({
        lineId: chosenLineId,
        lineName: this.lines[chosenLineId].name,
        color: this.lines[chosenLineId].color,
        fromId: path[idx],
        toId: path[endIdx],
        stationCount: endIdx - idx,
      });
      idx = endIdx;
    }

    // 检查是否在 5 个虚拟换乘站发生换乘
    const virtualTransferHits = [];
    for (let i = 0; i < segments.length - 1; i++) {
      const transferSt = this.stations[segments[i].toId];
      if (transferSt.vt) {
        const km1 = djk.dist[transferSt.id];
        const km2 = djk.dist[destId] - km1;
        const oldSplitFare = calcOldFare(km1) + calcOldFare(km2);
        const newThroughFare = djk.newFares[destId];
        virtualTransferHits.push({
          station: transferSt,
          fromLine: segments[i].lineName,
          toLine: segments[i + 1].lineName,
          oldSplitFare,
          newThroughFare,
          saved: oldSplitFare - newThroughFare,
        });
      }
    }

    const originName = this.stations[originId]?.n;
    const destName = this.stations[destId]?.n;
    const ovr = this.overrides.get(`${originName}:${destName}`) || this.overrides.get(`${destName}:${originName}`);
    const finalKm = (ovr && typeof ovr.km === 'number') ? ovr.km : djk.dist[destId];

    let fewerTransferRoute = null;
    if (segments.length > 1) {
      const alt = this.findFewerTransferRoute(originId, destId);
      if (alt && alt.segments.length < segments.length) {
        fewerTransferRoute = {
          ...alt,
          extraKm: Math.round((alt.km - finalKm) * 100) / 100,
        };
      }
    }

    return {
      path,
      km: finalKm,
      oldFare: djk.oldFares[destId],
      newFare: djk.newFares[destId],
      diff: djk.diffs[destId],
      segments,
      virtualTransferHits,
      isVerifiedOverride: Boolean(ovr),
      overrideReason: ovr?.reason || null,
      fewerTransferRoute,
    };
  }

  /**
   * 少换乘优先路径（状态空间 Dijkstra：换乘惩罚 1000km，同换乘次数下取最短里程）
   */
  findFewerTransferRoute(originId, destId) {
    if (originId === destId) return null;
    const TRANSFER_PENALTY = 1000;
    const bestCost = new Map();
    const prevState = new Map();
    const heap = [];

    for (const nb of this.adj[originId]) {
      for (const lid of nb.lineIds) {
        const lineName = this.lines[lid].name;
        const key = `${originId}|${lineName}`;
        if (!bestCost.has(key)) {
          bestCost.set(key, 0);
          heapPush(heap, [0, originId, lineName, lid, 0]);
        }
      }
    }

    let bestGoal = null;
    let bestGoalCost = Infinity;

    while (heap.length > 0) {
      const [cost, u, curLine, curLid, realKm] = heapPop(heap);
      const uKey = `${u}|${curLine}`;
      if (cost > (bestCost.get(uKey) ?? Infinity)) continue;
      if (cost >= bestGoalCost) break;

      if (u === destId) {
        bestGoal = { key: uKey, realKm };
        bestGoalCost = cost;
        break;
      }

      for (const nb of this.adj[u]) {
        for (const lid of nb.lineIds) {
          const nextLine = this.lines[lid].name;
          const isTransfer = nextLine !== curLine;
          const nCost = cost + nb.d + (isTransfer ? TRANSFER_PENALTY : 0);
          const nKey = `${nb.to}|${nextLine}`;
          if (nCost < (bestCost.get(nKey) ?? Infinity)) {
            bestCost.set(nKey, nCost);
            prevState.set(nKey, { prevKey: uKey, stationId: u, toId: nb.to, lid, lineName: nextLine, d: nb.d });
            heapPush(heap, [nCost, nb.to, nextLine, lid, realKm + nb.d]);
          }
        }
      }
    }

    if (!bestGoal) return null;

    const steps = [];
    let cur = bestGoal.key;
    while (prevState.has(cur)) {
      const st = prevState.get(cur);
      steps.push(st);
      cur = st.prevKey;
    }
    steps.reverse();
    if (steps.length === 0) return null;

    const path = [steps[0].stationId];
    const segments = [];
    for (const s of steps) {
      path.push(s.toId);
      const lastSeg = segments[segments.length - 1];
      if (lastSeg && lastSeg.lineName === s.lineName) {
        lastSeg.toId = s.toId;
        lastSeg.stationCount++;
      } else {
        segments.push({
          lineId: s.lid,
          lineName: s.lineName,
          color: this.lines[s.lid].color,
          fromId: s.stationId,
          toId: s.toId,
          stationCount: 1,
        });
      }
    }

    return {
      path,
      km: Math.round(bestGoal.realKm * 100) / 100,
      segments,
      transferCount: Math.max(0, segments.length - 1),
    };
  }

  /**
   * 扫描「提前 1~2 站下车省钱」彩蛋
   */
  findEarlyExitSaver(route, djk) {
    if (!route || route.path.length < 3) return null;
    const destId = route.path[route.path.length - 1];
    const destSt = this.stations[destId];
    const destNew = route.newFare;

    const candidates = [];
    // 1) 路径上倒数第 1、2 站
    for (const back of [1, 2]) {
      const idx = route.path.length - 1 - back;
      if (idx <= 0) continue;
      const stId = route.path[idx];
      const st = this.stations[stId];
      if (!st.reg) continue;
      const f = djk.newFares[stId];
      if (f > 0 && f < destNew) {
        const walkKm = geoDistKm(destSt.lng, destSt.lat, st.lng, st.lat);
        candidates.push({
          station: st,
          stopsBefore: back,
          fare: f,
          save: destNew - f,
          km: djk.dist[stId],
          walkKm,
        });
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.save - a.save || a.walkKm - b.walkKm);
    return candidates[0];
  }
}

function geoDistKm(lng1, lat1, lng2, lat2) {
  const R = 6371;
  const r = Math.PI / 180;
  const dp = (lat2 - lat1) * r;
  const dl = (lng2 - lng1) * r;
  const a =
    Math.sin(dp / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function heapPush(h, item) {
  h.push(item);
  let i = h.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (h[p][0] <= h[i][0]) break;
    [h[p], h[i]] = [h[i], h[p]];
    i = p;
  }
}

function heapPop(h) {
  const top = h[0];
  const last = h.pop();
  if (h.length > 0) {
    h[0] = last;
    let i = 0;
    const n = h.length;
    while (true) {
      let smallest = i;
      const l = 2 * i + 1;
      const r = 2 * i + 2;
      if (l < n && h[l][0] < h[smallest][0]) smallest = l;
      if (r < n && h[r][0] < h[smallest][0]) smallest = r;
      if (smallest === i) break;
      [h[i], h[smallest]] = [h[smallest], h[i]];
      i = smallest;
    }
  }
  return top;
}
