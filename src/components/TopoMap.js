/**
 * 模式 1：美化版数据驱动标准拓扑 SVG 线网图
 *  - 工程点阵底纹 + 适配 3180x2490 坐标系的加粗线条与双环换乘站
 *  - 自动放置官方线路编号徽标（1 / 2 / 11 / 15 ...）
 *  - 选定起终点后按换乘段官方色高亮，并自动缩放居中聚焦路线（fitRoute）
 *  - 支持雷达筛选高亮（如点击“+1元 · 12站”仅高亮并标出这 12 站）
 */
import { circleTierColor } from '../core/commuteCircle.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

export function diffColor(diff) {
  if (diff <= 0) return '#0f8a5f'; // 不涨
  if (diff === 1) return '#eab308'; // +1
  if (diff === 2) return '#f97316'; // +2
  return '#dc2626'; // +3 及以上
}

export function fareBandColor(fare) {
  if (fare <= 3) return '#059669';
  if (fare <= 4) return '#eab308';
  if (fare <= 6) return '#0284c7';
  if (fare <= 8) return '#f97316';
  if (fare <= 10) return '#e11d48';
  return '#9f1239';
}

function labelOffset(lg) {
  switch (lg) {
    case 1: return [0, -18, 'middle'];
    case 2: return [16, -12, 'start'];
    case 3: return [18, 6, 'start'];
    case 4: return [16, 22, 'start'];
    case 5: return [0, 26, 'middle'];
    case 6: return [-16, 22, 'end'];
    case 7: return [-18, 6, 'end'];
    case 8: return [-16, -12, 'end'];
    default: return [16, 6, 'start'];
  }
}

export function createTopoMap(containerEl, tooltipEl, { data, onPickStation }) {
  const [bx, by, bw, bh] = data.meta.bbox;

  const svg = svgEl('svg', {
    id: 'topo-svg',
    viewBox: `${bx} ${by} ${bw} ${bh}`,
    preserveAspectRatio: 'xMidYMid meet',
  });

  // 淡灰工程点阵底纹
  const defs = svgEl('defs');
  const pat = svgEl('pattern', {
    id: 'topo-dot-grid',
    width: 60,
    height: 60,
    patternUnits: 'userSpaceOnUse',
  });
  pat.appendChild(svgEl('circle', { cx: 30, cy: 30, r: 1.8, fill: '#cbd5e1', opacity: 0.55 }));
  defs.appendChild(pat);
  svg.appendChild(defs);

  const rootG = svgEl('g', { id: 'topo-root' });
  rootG.appendChild(svgEl('rect', { x: bx - 800, y: by - 800, width: bw + 1600, height: bh + 1600, fill: 'url(#topo-dot-grid)' }));

  const linesG = svgEl('g', { id: 'topo-lines' });
  const badgesG = svgEl('g', { id: 'topo-line-badges' });
  const circleG = svgEl('g', { id: 'topo-circle' });
  const routeG = svgEl('g', { id: 'topo-route' });
  const nodesG = svgEl('g', { id: 'topo-nodes' });
  const labelsG = svgEl('g', { id: 'topo-labels' });
  const markersG = svgEl('g', { id: 'topo-markers' });

  rootG.append(linesG, badgesG, circleG, routeG, nodesG, labelsG, markersG);
  svg.appendChild(rootG);
  containerEl.appendChild(svg);

  // 绘制线路底图（加粗至 10.5px）
  const lineNodes = [];
  const seenBadgeNames = new Set();
  for (const L of data.lines) {
    const ptsStr = L.pts.map((p) => `${p[0]},${p[1]}`).join(' ');
    const poly = svgEl('polyline', {
      points: ptsStr,
      fill: 'none',
      stroke: L.color,
      'stroke-width': L.nonAdj ? 6.5 : 10.5,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      opacity: L.nonAdj ? 0.55 : 0.9,
    });
    if (L.nonAdj) {
      poly.setAttribute('stroke-dasharray', '16 12');
    }
    linesG.appendChild(poly);
    lineNodes.push({ L, poly });

    // 在每条线的端点放置官方标准色线路编号徽标（同线多支线去重）
    if (!seenBadgeNames.has(L.name) && L.stations.length > 0 && !L.loop) {
      seenBadgeNames.add(L.name);
      const endSt = data.stations[L.stations[0]];
      const shortTxt = L.name.replace('号线', '').replace('轨道交通', '').replace('市域机场线', '机场');
      const bwBadge = shortTxt.length >= 2 ? 48 : 34;
      const g = svgEl('g', {
        transform: `translate(${endSt.x}, ${endSt.y - 34})`,
        'pointer-events': 'none',
      });
      g.appendChild(
        svgEl('rect', {
          x: -bwBadge / 2,
          y: -14,
          width: bwBadge,
          height: 28,
          rx: 8,
          fill: L.color,
          stroke: '#ffffff',
          'stroke-width': 2.5,
        })
      );
      const bt = svgEl('text', {
        x: 0,
        y: 6,
        'text-anchor': 'middle',
        fill: L.name === '3号线' ? '#1e293b' : '#ffffff',
        'font-size': 16,
        'font-weight': 800,
      });
      bt.textContent = shortTxt;
      g.appendChild(bt);
      badgesG.appendChild(g);
    }
  }

  // 绘制站点与标签
  const stCircles = new Map();
  const stRings = new Map();
  const stLabels = new Map();
  const stHits = new Map();

  for (const st of data.stations) {
    const primaryLineColor = st.lines.length ? data.lines[st.lines[0]].color : '#64748b';
    const baseR = st.vt ? 11.5 : st.t ? 10 : 7.2;

    // 虚拟换乘外圈脉冲光环
    let outerRing = null;
    if (st.vt || st.t) {
      outerRing = svgEl('circle', {
        cx: st.x,
        cy: st.y,
        r: baseR + 4.5,
        fill: st.vt ? 'rgba(200, 62, 43, 0.14)' : 'none',
        stroke: st.vt ? '#c83e2b' : '#334155',
        'stroke-width': st.vt ? 2.6 : 1.8,
        'pointer-events': 'none',
      });
      nodesG.appendChild(outerRing);
      stRings.set(st.id, outerRing);
    }

    const c = svgEl('circle', {
      cx: st.x,
      cy: st.y,
      r: baseR,
      fill: '#ffffff',
      stroke: st.vt ? '#c83e2b' : st.t ? '#1e293b' : primaryLineColor,
      'stroke-width': st.vt ? 3.5 : st.t ? 3 : 2.6,
      'data-sid': st.id,
      style: 'cursor:pointer',
    });

    const hit = svgEl('circle', {
      cx: st.x,
      cy: st.y,
      r: 20,
      fill: 'transparent',
      'data-sid': st.id,
      style: 'cursor:pointer',
    });

    const [dx, dy, anc] = labelOffset(st.lg);
    const txt = svgEl('text', {
      x: st.x + dx,
      y: st.y + dy,
      'text-anchor': anc,
      'font-size': st.t || st.vt ? 22 : 18,
      'font-weight': st.t || st.vt ? 700 : 500,
      fill: '#0f172a',
      stroke: '#ffffff',
      'stroke-width': 5.5,
      'paint-order': 'stroke',
      'stroke-linejoin': 'round',
      'pointer-events': 'none',
    });
    txt.textContent = st.n;

    const onEnter = (e) => showTooltip(e, st);
    const onMove = (e) => moveTooltip(e);
    const onLeave = () => {
      tooltipEl.hidden = true;
    };
    const onClick = (e) => {
      e.stopPropagation();
      onPickStation(st.id);
    };

    [c, hit].forEach((node) => {
      node.addEventListener('mouseenter', onEnter);
      node.addEventListener('mousemove', onMove);
      node.addEventListener('mouseleave', onLeave);
      node.addEventListener('click', onClick);
    });

    nodesG.append(c, hit);
    labelsG.appendChild(txt);
    stCircles.set(st.id, c);
    stLabels.set(st.id, txt);
    stHits.set(st.id, hit);
  }

  let k = 1;
  let tx = 0;
  let ty = 0;
  const activePointers = new Map();
  let pinchStartDist = 0;
  let pinchStartK = 1;
  let lastState = {
    originId: null,
    destId: null,
    radarMode: 'diff',
    radarFilter: null,
    djk: null,
    route: null,
  };

  function applyTransform() {
    rootG.setAttribute('transform', `translate(${tx} ${ty}) scale(${k})`);
    updateLabelVisibility();
  }

  function matchesRadarFilter(st, state) {
    if (!state.radarFilter || !state.djk || st.reg === 0 || st.id === state.originId) return true;
    const { kind, key } = state.radarFilter;
    if (kind === 'diff') {
      const df = state.djk.diffs[st.id];
      if (key === 'same') return df <= 0;
      if (key === 'p1') return df === 1;
      if (key === 'p2') return df === 2;
      if (key === 'p3') return df >= 3;
    } else if (kind === 'fare') {
      const f = state.djk.newFares[st.id];
      if (key === 'f3') return f === 3;
      if (key === 'f4') return f === 4;
      if (key === 'f56') return f === 5 || f === 6;
      if (key === 'f78') return f === 7 || f === 8;
      if (key === 'f9p') return f >= 9;
    }
    return true;
  }

  function updateLabelVisibility() {
    const {
      originId,
      destId,
      route,
      radarMode,
      radarFilter,
      djk,
      circleStats,
      circleHideOutside,
      circleCompareOld,
    } = lastState;
    const pathSet = new Set(route ? route.path : []);
    const hasFilter = Boolean(radarFilter && djk);
    const isCircle = radarMode === 'circle' && originId !== null && !route && Boolean(circleStats);
    const farSet = isCircle ? new Set(circleStats.farthestStations.map((f) => f.id)) : null;

    for (const st of data.stations) {
      const txt = stLabels.get(st.id);
      const isPin = st.id === originId || st.id === destId;
      const inPath = pathSet.has(st.id);

      let show = false;
      let fillCol = '#0f172a';
      if (isPin) {
        show = false; // 起终点使用独立高对比度胶囊标签
      } else if (isCircle) {
        const inReach = circleStats.reachableIds.has(st.id);
        const inLost = circleCompareOld && circleStats.lostIds.has(st.id);
        if (inReach) {
          show =
            circleStats.reachableIds.size <= 45 ||
            st.t === 1 ||
            st.vt !== '' ||
            farSet.has(st.id) ||
            k >= 1.55;
        } else if (inLost) {
          show = k >= 1.6;
          fillCol = '#be123c';
        } else {
          show = !circleHideOutside && k >= 2.2;
        }
      } else if (hasFilter && matchesRadarFilter(st, lastState)) {
        // 如果筛选结果 <= 30 站，直接把站名全亮出来方便查看
        show = k >= 1.2 || st.t === 1 || lastState.radarFilterCount <= 32;
      } else if (inPath) {
        show = st.t === 1 || k >= 1.5;
      } else if (k >= 2.0) {
        show = true;
      } else if (k >= 1.28) {
        show = st.t === 1 || st.vt !== '';
      } else {
        show = st.vt !== '' || st.lines.length >= 3;
      }
      txt.style.display = show ? '' : 'none';
      txt.setAttribute('fill', fillCol);
      // 随放大倍率反向微调字号，避免放大后文字过大
      const baseFont = st.t || st.vt ? 21 : 17;
      txt.setAttribute('font-size', (baseFont / Math.max(1, Math.sqrt(k))).toFixed(1));
    }
  }

  function resetView() {
    // 默认 1.28x 略聚焦中心城区，整体饱满清晰
    k = 1.28;
    const cx = bx + bw * 0.49;
    const cy = by + bh * 0.48;
    tx = cx * (1 - k);
    ty = cy * (1 - k);
    applyTransform();
  }

  function fitRoute(route) {
    if (!route || route.path.length < 2) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const sid of route.path) {
      const s = data.stations[sid];
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.y > maxY) maxY = s.y;
    }
    const padX = Math.max(220, (maxX - minX) * 0.28);
    const padY = Math.max(180, (maxY - minY) * 0.28);
    const spanX = (maxX - minX) + padX * 2;
    const spanY = (maxY - minY) + padY * 2;
    const nk = Math.min(3.2, Math.max(1.05, Math.min(bw / spanX, bh / spanY)));

    const routeCx = (minX + maxX) / 2;
    const routeCy = (minY + maxY) / 2;
    const viewCx = bx + bw / 2;
    const viewCy = by + bh / 2;

    k = nk;
    tx = viewCx - routeCx * k;
    ty = viewCy - routeCy * k;
    applyTransform();
  }

  function fitStations(idSet) {
    if (!idSet || idSet.size === 0) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let count = 0;
    for (const sid of idSet) {
      const s = data.stations[sid];
      if (!s) continue;
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.y > maxY) maxY = s.y;
      count++;
    }
    if (count === 0) return;
    const padX = Math.max(180, (maxX - minX) * 0.16);
    const padY = Math.max(160, (maxY - minY) * 0.16);
    const spanX = (maxX - minX) + padX * 2;
    const spanY = (maxY - minY) + padY * 2;
    const nk = Math.min(3.0, Math.max(1.05, Math.min(bw / spanX, bh / spanY)));

    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const viewCx = bx + bw / 2;
    const viewCy = by + bh / 2;

    k = nk;
    tx = viewCx - cx * k;
    ty = viewCy - cy * k;
    applyTransform();
  }

  function zoomBy(factor, cxRatio = 0.5, cyRatio = 0.5) {
    const nk = Math.min(4.8, Math.max(0.85, k * factor));
    const px = bx + cxRatio * bw;
    const py = by + cyRatio * bh;
    tx = px - ((px - tx) * nk) / k;
    ty = py - ((py - ty) * nk) / k;
    k = nk;
    applyTransform();
  }

  svg.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const rx = (e.clientX - rect.left) / rect.width;
      const ry = (e.clientY - rect.top) / rect.height;
      zoomBy(e.deltaY < 0 ? 1.15 : 0.87, rx, ry);
    },
    { passive: false }
  );

  svg.addEventListener('pointerdown', (e) => {
    // 若点击站点且当前只有单指，交由站点 click 处理；若双指缩放则接管
    if (e.target.dataset && e.target.dataset.sid !== undefined && activePointers.size === 0) {
      return;
    }
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      svg.setPointerCapture(e.pointerId);
    } catch {}
    if (activePointers.size === 2) {
      const [p1, p2] = [...activePointers.values()];
      pinchStartDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      pinchStartK = k;
    }
  });

  svg.addEventListener('pointermove', (e) => {
    if (!activePointers.has(e.pointerId)) return;
    const prev = activePointers.get(e.pointerId);
    const cur = { x: e.clientX, y: e.clientY };
    activePointers.set(e.pointerId, cur);

    const rect = svg.getBoundingClientRect();
    const scale = Math.max(bw / Math.max(1, rect.width), bh / Math.max(1, rect.height));

    if (activePointers.size === 1) {
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      tx += dx * scale;
      ty += dy * scale;
      applyTransform();
    } else if (activePointers.size === 2 && pinchStartDist > 0) {
      const [p1, p2] = [...activePointers.values()];
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const nk = Math.min(4.8, Math.max(0.85, pinchStartK * (dist / pinchStartDist)));
      const midRx = ((p1.x + p2.x) / 2 - rect.left) / Math.max(1, rect.width);
      const midRy = ((p1.y + p2.y) / 2 - rect.top) / Math.max(1, rect.height);
      const px = bx + midRx * bw;
      const py = by + midRy * bh;
      tx = px - ((px - tx) * nk) / k;
      ty = py - ((py - ty) * nk) / k;
      k = nk;
      applyTransform();
    }
  });

  function releasePtr(e) {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) pinchStartDist = 0;
    try {
      svg.releasePointerCapture(e.pointerId);
    } catch {}
  }

  svg.addEventListener('pointerup', releasePtr);
  svg.addEventListener('pointercancel', releasePtr);

  function showTooltip(e, st) {
    const { originId, djk, radarMode, circleBudget, circleStats } = lastState;
    const lineNames = [...new Set(st.lines.map((lid) => data.lines[lid].name))].join(' · ');
    let extra = '';
    if (st.reg === 0) {
      extra = `<div style="color:#7dd3fc;margin-top:3px">市域/磁浮专属站 · 本次不调价</div>`;
    } else if (originId !== null && djk) {
      if (st.id === originId) {
        extra = `<div style="color:#38bdf8;margin-top:3px;font-weight:700">当前起点站</div>`;
      } else {
        const fo = djk.oldFares[st.id];
        const fn = djk.newFares[st.id];
        const df = djk.diffs[st.id];
        const km = djk.dist[st.id];
        const isLost =
          radarMode === 'circle' &&
          circleStats &&
          circleStats.lostIds.has(st.id);
        extra = `<div style="margin-top:4px;border-top:1px solid rgba(255,255,255,.15);padding-top:4px">
          约 ${km.toFixed(1)} km · 旧 <b>¥${fo}</b> → 新 <b>¥${fn}</b>
          <span style="margin-left:4px;color:${df > 0 ? '#fca5a5' : '#6ee7b7'}">(${
          df > 0 ? '+' + df : '不变'
        })</span>
          ${isLost ? `<div style="color:#fda4af;margin-top:2px">调价前 ¥${fo}（≤¥${circleBudget}），现涨至 ¥${fn}</div>` : ''}
        </div>`;
      }
    }
    tooltipEl.innerHTML = `
      <div style="font-weight:700">${st.n}${st.vt ? ' <span style="color:#fca5a5;font-size:11px">[虚拟换乘]</span>' : ''}</div>
      <div style="color:#cbd5e1;font-size:11.5px">${lineNames}</div>
      ${extra}
    `;
    tooltipEl.hidden = false;
    moveTooltip(e);
  }

  function moveTooltip(e) {
    const rect = containerEl.getBoundingClientRect();
    const x = Math.min(rect.width - 210, Math.max(8, e.clientX - rect.left + 14));
    const y = Math.min(rect.height - 90, Math.max(8, e.clientY - rect.top - 12));
    tooltipEl.style.left = `${x}px`;
    tooltipEl.style.top = `${y}px`;
  }

  function render(state) {
    lastState = state;
    const {
      originId,
      destId,
      radarMode,
      radarFilter,
      djk,
      route,
      circleStats,
      circleBudget,
      circleHideOutside,
      circleCompareOld,
    } = state;
    const hasOrigin = originId !== null && djk !== null;
    const hasRoute = route !== null;
    const isCircle = radarMode === 'circle' && hasOrigin && !hasRoute && Boolean(circleStats);

    circleG.innerHTML = '';

    // 1. 底图线路透明度
    for (const { L, poly } of lineNodes) {
      if (isCircle) {
        poly.setAttribute('opacity', circleHideOutside ? 0 : 0.22);
        poly.setAttribute('stroke-width', L.nonAdj ? 4.5 : 7);
      } else if (hasRoute) {
        poly.setAttribute('opacity', L.nonAdj ? 0.14 : 0.34);
        poly.setAttribute('stroke-width', L.nonAdj ? 5 : 7.5);
      } else if (hasOrigin && radarMode !== 'line') {
        poly.setAttribute('opacity', L.nonAdj ? 0.2 : 0.42);
        poly.setAttribute('stroke-width', L.nonAdj ? 5.5 : 8.5);
      } else {
        poly.setAttribute('opacity', L.nonAdj ? 0.55 : 0.9);
        poly.setAttribute('stroke-width', L.nonAdj ? 6.5 : 10.5);
      }
    }
    badgesG.setAttribute('opacity', isCircle ? (circleHideOutside ? 0 : 0.32) : hasRoute ? 0.35 : 0.95);

    // 1.5 通勤圈可达子网边段 & 起点雷达脉冲
    if (isCircle) {
      if (circleCompareOld && circleStats.lostEdges.length > 0) {
        for (const e of circleStats.lostEdges) {
          const s1 = data.stations[e.u];
          const s2 = data.stations[e.v];
          if (!s1 || !s2) continue;
          circleG.appendChild(
            svgEl('line', {
              x1: s1.x,
              y1: s1.y,
              x2: s2.x,
              y2: s2.y,
              stroke: '#ef4444',
              'stroke-width': 5.5,
              'stroke-dasharray': '10 10',
              'stroke-linecap': 'round',
              opacity: 0.52,
            })
          );
        }
      }

      for (const e of circleStats.reachableEdges) {
        const s1 = data.stations[e.u];
        const s2 = data.stations[e.v];
        if (!s1 || !s2) continue;
        circleG.appendChild(
          svgEl('line', {
            x1: s1.x,
            y1: s1.y,
            x2: s2.x,
            y2: s2.y,
            stroke: '#ffffff',
            'stroke-width': 19,
            'stroke-linecap': 'round',
            opacity: 0.9,
          })
        );
      }
      for (const e of circleStats.reachableEdges) {
        const s1 = data.stations[e.u];
        const s2 = data.stations[e.v];
        if (!s1 || !s2) continue;
        circleG.appendChild(
          svgEl('line', {
            x1: s1.x,
            y1: s1.y,
            x2: s2.x,
            y2: s2.y,
            stroke: e.color,
            'stroke-width': 11,
            'stroke-linecap': 'round',
            opacity: 0.96,
          })
        );
      }

      const oSt = data.stations[originId];
      if (oSt) {
        circleG.appendChild(
          svgEl('circle', {
            cx: oSt.x,
            cy: oSt.y,
            r: 22,
            fill: 'rgba(2, 132, 199, 0.22)',
            stroke: '#0284c7',
            'stroke-width': 2.5,
            class: 'topo-origin-pulse',
            'pointer-events': 'none',
          })
        );
      }

      if (state.circlePeekId != null && state.circlePeekId !== originId) {
        const pSt = data.stations[state.circlePeekId];
        if (pSt) {
          circleG.appendChild(
            svgEl('circle', {
              cx: pSt.x,
              cy: pSt.y,
              r: 16,
              fill: 'rgba(15, 23, 42, 0.12)',
              stroke: '#0f172a',
              'stroke-width': 3.5,
              'pointer-events': 'none',
            })
          );
        }
      }
    }

    // 2. 站点着色与筛选高亮
    const pathSet = new Set(route ? route.path : []);
    for (const st of data.stations) {
      const c = stCircles.get(st.id);
      const ring = stRings.get(st.id);
      const hit = stHits.get(st.id);
      const primaryColor = st.lines.length ? data.lines[st.lines[0]].color : '#64748b';
      const inFilter = matchesRadarFilter(st, state);

      // 每次渲染先恢复显隐，避免从 circle 模式切出后残留隐藏
      c.style.display = '';
      if (hit) hit.style.display = '';
      if (ring) ring.style.display = '';

      if (isCircle) {
        const inReach = circleStats.reachableIds.has(st.id);
        const inLost = circleCompareOld && circleStats.lostIds.has(st.id);

        if (st.id === originId) {
          c.setAttribute('fill', '#0284c7');
          c.setAttribute('stroke', '#ffffff');
          c.setAttribute('r', 15.5);
          c.setAttribute('stroke-width', 4);
          c.setAttribute('opacity', 1);
          if (ring) ring.setAttribute('opacity', 0.9);
        } else if (inReach) {
          c.setAttribute('fill', circleTierColor(djk.newFares[st.id]));
          c.setAttribute('stroke', '#ffffff');
          c.setAttribute('r', st.t ? 10.5 : 8);
          c.setAttribute('stroke-width', 2.8);
          c.setAttribute('opacity', 1);
          if (ring) ring.setAttribute('opacity', 0.85);
        } else if (inLost) {
          c.setAttribute('fill', '#fff1f2');
          c.setAttribute('stroke', '#ef4444');
          c.setAttribute('r', 7.5);
          c.setAttribute('stroke-width', 2.6);
          c.setAttribute('opacity', 0.92);
          if (ring) ring.setAttribute('opacity', 0.35);
        } else {
          if (circleHideOutside) {
            c.style.display = 'none';
            if (hit) hit.style.display = 'none';
            if (ring) ring.style.display = 'none';
          } else {
            c.setAttribute('fill', '#cbd5e1');
            c.setAttribute('stroke', '#94a3b8');
            c.setAttribute('r', 5.5);
            c.setAttribute('stroke-width', 1.5);
            c.setAttribute('opacity', 0.3);
            if (ring) ring.setAttribute('opacity', 0.16);
          }
        }
        continue;
      }

      if (st.id === originId) {
        c.setAttribute('fill', '#0284c7');
        c.setAttribute('stroke', '#ffffff');
        c.setAttribute('r', 15);
        c.setAttribute('stroke-width', 4);
        c.setAttribute('opacity', 1);
      } else if (st.id === destId) {
        c.setAttribute('fill', '#c83e2b');
        c.setAttribute('stroke', '#ffffff');
        c.setAttribute('r', 15);
        c.setAttribute('stroke-width', 4);
        c.setAttribute('opacity', 1);
      } else if (hasOrigin && st.reg === 1 && radarMode !== 'line') {
        const col =
          radarMode === 'diff'
            ? diffColor(djk.diffs[st.id])
            : fareBandColor(djk.newFares[st.id]);
        c.setAttribute('fill', col);
        c.setAttribute('stroke', '#ffffff');
        const r = pathSet.has(st.id) ? 11 : radarFilter && inFilter ? 11 : st.t ? 9.5 : 7.2;
        c.setAttribute('r', r);
        c.setAttribute('stroke-width', pathSet.has(st.id) || (radarFilter && inFilter) ? 3 : 2);
        c.setAttribute('opacity', radarFilter && !inFilter ? 0.16 : 1);
      } else {
        c.setAttribute('fill', '#ffffff');
        c.setAttribute('stroke', st.vt ? '#c83e2b' : st.t ? '#1e293b' : primaryColor);
        c.setAttribute('r', st.vt ? 11.5 : st.t ? 10 : 7.2);
        c.setAttribute('stroke-width', st.vt ? 3.5 : st.t ? 3 : 2.6);
        c.setAttribute('opacity', hasRoute && !pathSet.has(st.id) ? 0.35 : 1);
      }
      if (ring) {
        ring.setAttribute('opacity', radarFilter && !inFilter ? 0.15 : hasRoute && !pathSet.has(st.id) ? 0.3 : 1);
      }
    }

    // 3. 分段官方色高亮路径
    routeG.innerHTML = '';
    markersG.innerHTML = '';
    if (hasRoute) {
      // 白底光晕层
      const fullPts = route.path.map((sid) => `${data.stations[sid].x},${data.stations[sid].y}`).join(' ');
      routeG.appendChild(
        svgEl('polyline', {
          points: fullPts,
          fill: 'none',
          stroke: '#ffffff',
          'stroke-width': 22,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          opacity: 0.92,
        })
      );

      // 按换乘段用各线官方颜色绘制
      for (const seg of route.segments) {
        const iStart = route.path.indexOf(seg.fromId);
        const iEnd = route.path.indexOf(seg.toId, iStart);
        if (iStart === -1 || iEnd === -1) continue;
        const segPts = route.path
          .slice(iStart, iEnd + 1)
          .map((sid) => `${data.stations[sid].x},${data.stations[sid].y}`)
          .join(' ');
        routeG.appendChild(
          svgEl('polyline', {
            points: segPts,
            fill: 'none',
            stroke: seg.color,
            'stroke-width': 13,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
          })
        );
      }
    }

    // 4. 起终点高对比度胶囊气泡
    if (originId !== null) {
      drawPillBadge(
        data.stations[originId],
        isCircle ? `≤¥${circleBudget}` : '起',
        '#0284c7'
      );
    }
    if (destId !== null) drawPillBadge(data.stations[destId], '终', '#c83e2b');

    updateLabelVisibility();
  }

  function drawPillBadge(st, prefix, color) {
    const label = `${prefix} · ${st.n}`;
    const w = Math.max(96, label.length * 19 + 24);
    const g = svgEl('g', { transform: `translate(${st.x}, ${st.y - 38})`, 'pointer-events': 'none' });
    g.appendChild(
      svgEl('rect', {
        x: -w / 2,
        y: -20,
        width: w,
        height: 34,
        rx: 17,
        fill: color,
        stroke: '#ffffff',
        'stroke-width': 3.5,
      })
    );
    const t = svgEl('text', {
      x: 0,
      y: 4,
      'text-anchor': 'middle',
      fill: '#ffffff',
      'font-size': 18,
      'font-weight': 800,
    });
    t.textContent = label;
    g.appendChild(t);
    markersG.appendChild(g);
  }

  resetView();

  return {
    render,
    fitRoute,
    fitStations,
    zoomIn: () => zoomBy(1.25),
    zoomOut: () => zoomBy(0.8),
    resetView,
  };
}
