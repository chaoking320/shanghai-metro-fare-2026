/**
 * 上海地铁「N 元通勤圈」核心统计与子网裁剪引擎
 * 严格按地铁路网实际计费里程（Dijkstra + 官方覆写）筛选可达站点与边段
 */

export const MIN_CIRCLE_BUDGET = 3;
export const MAX_CIRCLE_BUDGET = 15;
export const CIRCLE_BUDGETS = [3, 4, 5, 6, 7, 8];

export const NEW_BUDGET_KM = {
  3: 4,
  4: 8,
  5: 12,
  6: 16,
  7: 23,
  8: 30,
  9: 40,
  10: 50,
};

export const OLD_BUDGET_KM = {
  3: 6,
  4: 16,
  5: 26,
  6: 36,
  7: 46,
  8: 56,
  9: 66,
};

export function getNewBudgetKm(fare) {
  const f = Math.max(MIN_CIRCLE_BUDGET, Math.min(MAX_CIRCLE_BUDGET, Math.round(Number(fare) || 5)));
  if (NEW_BUDGET_KM[f]) return NEW_BUDGET_KM[f];
  return 50 + (f - 10) * 15;
}

export function getOldBudgetKm(fare) {
  const f = Math.max(MIN_CIRCLE_BUDGET, Math.min(MAX_CIRCLE_BUDGET, Math.round(Number(fare) || 5)));
  if (OLD_BUDGET_KM[f]) return OLD_BUDGET_KM[f];
  return 66 + (f - 9) * 10;
}

export function circleTierColor(fare) {
  if (fare <= 3) return '#059669';
  if (fare === 4) return '#eab308';
  if (fare === 5) return '#0284c7';
  if (fare === 6) return '#7c3aed';
  if (fare === 7) return '#f97316';
  if (fare === 8) return '#e11d48';
  if (fare === 9) return '#dc2626';
  return '#9f1239';
}

/**
 * 基于单源最短路结果计算指定预算（默认 5 元 / 12km）的通勤圈统计与子网拓扑
 */
export function computeCircleStats(data, djk, originId, budget = 5) {
  if (!data || !djk || originId == null) return null;
  const originSt = data.stations[originId];
  if (!originSt || originSt.reg === 0) return null;

  const cutoffKm = getNewBudgetKm(budget);
  const oldCutoffKm = getOldBudgetKm(budget);

  const reachableIds = new Set([originId]);
  const lostIds = new Set();

  const tierCounts = new Map();
  for (let f = 3; f <= budget; f++) tierCounts.set(f, 0);

  let totalRegular = 0;
  let oldReachableCount = 0;
  let boundaryRiskCount = 0;
  const lineMap = new Map();
  const candidatesFarthest = [];

  for (let i = 0; i < data.stations.length; i++) {
    const st = data.stations[i];
    if (st.reg !== 1 || i === originId) continue;
    totalRegular++;

    const distKm = djk.dist[i];
    const fn = djk.newFares[i];
    const fo = djk.oldFares[i];
    if (!Number.isFinite(distKm) || fn <= 0) continue;

    if (fo > 0 && fo <= budget) {
      oldReachableCount++;
    }

    if (fn <= budget) {
      reachableIds.add(i);
      const tier = Math.max(3, Math.min(budget, fn));
      tierCounts.set(tier, (tierCounts.get(tier) || 0) + 1);

      if (Math.abs(distKm - cutoffKm) <= 0.35) {
        boundaryRiskCount++;
      }

      for (const lid of st.lines) {
        const L = data.lines[lid];
        if (L && !L.nonAdj && !lineMap.has(L.name)) {
          lineMap.set(L.name, { name: L.name, color: L.color });
        }
      }

      const primaryLine = st.lines.length ? data.lines[st.lines[0]] : null;
      candidatesFarthest.push({
        id: st.id,
        name: st.n,
        km: distKm,
        fare: fn,
        oldFare: fo,
        lineName: primaryLine ? primaryLine.name : '',
        lineColor: primaryLine ? primaryLine.color : '#0284c7',
      });
    } else if (fo > 0 && fo <= budget) {
      lostIds.add(i);
    }
  }

  for (const lid of originSt.lines) {
    const L = data.lines[lid];
    if (L && !L.nonAdj && !lineMap.has(L.name)) {
      lineMap.set(L.name, { name: L.name, color: L.color });
    }
  }

  const newReachableCount = reachableIds.size - 1;
  const coveragePct = totalRegular > 0
    ? Math.round((newReachableCount / totalRegular) * 1000) / 10
    : 0;
  const shrunkCount = Math.max(0, oldReachableCount - newReachableCount);
  const shrunkPct = oldReachableCount > 0
    ? Math.round((shrunkCount / oldReachableCount) * 1000) / 10
    : 0;

  const byFare = [];
  for (let f = 3; f <= budget; f++) {
    byFare.push({
      fare: f,
      count: tierCounts.get(f) || 0,
      color: circleTierColor(f),
    });
  }

  candidatesFarthest.sort((a, b) => b.km - a.km || b.fare - a.fare);
  const farthestStations = candidatesFarthest.slice(0, 6);
  const coveredLines = [...lineMap.values()];

  const reachableEdges = [];
  const lostEdges = [];
  for (const [u, v, _d, lineIds] of data.edges) {
    const color = lineIds && lineIds.length && data.lines[lineIds[0]]
      ? data.lines[lineIds[0]].color
      : '#0284c7';
    const uReach = reachableIds.has(u);
    const vReach = reachableIds.has(v);
    if (uReach && vReach) {
      reachableEdges.push({ u, v, color });
    } else if (
      (lostIds.has(u) || lostIds.has(v)) &&
      (uReach || lostIds.has(u)) &&
      (vReach || lostIds.has(v))
    ) {
      lostEdges.push({ u, v, color });
    }
  }

  return {
    originId,
    budget,
    cutoffKm,
    oldCutoffKm,
    totalRegular,
    reachableIds,
    lostIds,
    newReachableCount,
    oldReachableCount,
    coveragePct,
    shrunkCount,
    shrunkPct,
    byFare,
    coveredLines,
    farthestStations,
    boundaryRiskCount,
    reachableEdges,
    lostEdges,
  };
}
