/**
 * 交互式新旧票价阶梯图（带当前路线“你在这里”打点 + 里程滑块试算）
 */
import { NEW_BANDS, OLD_BANDS, calcNewFare, calcOldFare } from '../core/fareEngine.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function buildStepPoints(bands, maxKm, X, Y, tailFn) {
  const pts = [];
  let prevKm = 0;
  for (const [up, price] of bands) {
    if (prevKm >= maxKm) break;
    const endKm = Math.min(up, maxKm);
    pts.push([X(prevKm), Y(price)], [X(endKm), Y(price)]);
    prevKm = endKm;
  }
  while (prevKm < maxKm) {
    const nextKm = Math.min(maxKm, prevKm + 10);
    const p = tailFn(prevKm + 1);
    pts.push([X(prevKm), Y(p)], [X(nextKm), Y(p)]);
    prevKm = nextKm;
  }
  return pts;
}

export function createFareLadder(mountEl) {
  mountEl.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>新旧票价阶梯对比：你的行程落在哪一档？</h2>
        <p>灰虚线为旧规（0–6km 3 元，后每 10km +1 元）；朱砂实线为 12 月 1 日新规（0–4km 3 元，后续 4/4/4/7/7/10/10km +1 元，50km 以上每 15km +1 元，目前全网最高 15 元）。</p>
      </div>
    </div>
    <svg id="ladder-svg" class="ladder-svg" viewBox="0 0 1000 320"></svg>
    <div class="ladder-controls">
      <span style="font-weight:600">拖动里程试算：</span>
      <input type="range" id="ladder-km-slider" min="1" max="125" step="0.5" value="24" />
      <span id="ladder-km-readout" style="min-width:240px;font-weight:600"></span>
    </div>
  `;

  const svg = mountEl.querySelector('#ladder-svg');
  const slider = mountEl.querySelector('#ladder-km-slider');
  const readout = mountEl.querySelector('#ladder-km-readout');

  const W = 1000;
  const H = 320;
  const M = { l: 64, r: 44, t: 24, b: 44 };
  const MAX_KM = 125;
  const MAX_Y = 16;
  const X = (km) => M.l + (Math.min(MAX_KM, Math.max(0, km)) / MAX_KM) * (W - M.l - M.r);
  const Y = (v) => H - M.b - (v / MAX_Y) * (H - M.t - M.b);

  const el = (t, a = {}) => {
    const n = document.createElementNS(SVG_NS, t);
    for (const [k, v] of Object.entries(a)) n.setAttribute(k, String(v));
    return n;
  };

  // 网格
  for (let v = 0; v <= 16; v += 2) {
    svg.appendChild(el('line', { x1: M.l, y1: Y(v), x2: W - M.r, y2: Y(v), stroke: '#e2e8f0' }));
    const t = el('text', { x: M.l - 10, y: Y(v) + 4, fill: '#64748b', 'font-size': 12, 'text-anchor': 'end' });
    t.textContent = `${v}元`;
    svg.appendChild(t);
  }
  for (let km = 0; km <= 120; km += 15) {
    svg.appendChild(el('line', { x1: X(km), y1: M.t, x2: X(km), y2: H - M.b, stroke: '#f1f5f9' }));
    const t = el('text', { x: X(km), y: H - M.b + 20, fill: '#64748b', 'font-size': 12, 'text-anchor': 'middle' });
    t.textContent = `${km}km`;
    svg.appendChild(t);
  }

  // 计次票 4.33 ~ 5.43 元折算带
  const yHi = Y(5.43);
  const yLo = Y(4.33);
  svg.appendChild(el('rect', { x: M.l, y: yHi, width: W - M.l - M.r, height: yLo - yHi, fill: '#f59e0b', opacity: 0.12 }));
  svg.appendChild(el('line', { x1: M.l, y1: yHi, x2: W - M.r, y2: yHi, stroke: '#d97706', 'stroke-dasharray': '4 4', opacity: 0.7 }));
  svg.appendChild(el('line', { x1: M.l, y1: yLo, x2: W - M.r, y2: yLo, stroke: '#d97706', 'stroke-dasharray': '4 4', opacity: 0.7 }));
  const bandTxt = el('text', { x: W - M.r - 6, y: yHi - 6, fill: '#b45309', 'font-size': 11.5, 'font-weight': 700, 'text-anchor': 'end' });
  bandTxt.textContent = '计次票折算成本带：4.33 – 5.43 元/次';
  svg.appendChild(bandTxt);

  const oldPts = buildStepPoints(OLD_BANDS, MAX_KM, X, Y, calcOldFare);
  const newPts = buildStepPoints(NEW_BANDS, MAX_KM, X, Y, calcNewFare);
  const toD = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');

  // 差额阴影
  const areaD = `${toD(newPts)} L${oldPts
    .slice()
    .reverse()
    .map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`)
    .join(' L')} Z`;
  svg.appendChild(el('path', { d: areaD, fill: '#c83e2b', opacity: 0.08 }));
  svg.appendChild(el('path', { d: toD(oldPts), fill: 'none', stroke: '#64748b', 'stroke-width': 2.2, 'stroke-dasharray': '6 4' }));
  svg.appendChild(el('path', { d: toD(newPts), fill: 'none', stroke: '#c83e2b', 'stroke-width': 3 }));

  // 交互打点层
  const markerG = el('g');
  svg.appendChild(markerG);

  function renderPoint(km, labelPrefix = '试算里程') {
    const clamped = Math.min(MAX_KM, Math.max(0.5, km));
    const fo = calcOldFare(km);
    const fn = calcNewFare(km);
    const diff = fn - fo;
    const gx = X(clamped);
    const gyNew = Y(fn);
    const gyOld = Y(fo);

    markerG.innerHTML = '';
    markerG.appendChild(el('line', { x1: gx, y1: M.t, x2: gx, y2: H - M.b, stroke: '#0f172a', 'stroke-dasharray': '3 3', opacity: 0.45 }));
    markerG.appendChild(el('circle', { cx: gx, cy: gyOld, r: 5, fill: '#64748b', stroke: '#fff', 'stroke-width': 2 }));
    markerG.appendChild(el('circle', { cx: gx, cy: gyNew, r: 6.5, fill: '#c83e2b', stroke: '#fff', 'stroke-width': 2 }));

    const anchor = clamped > 92 ? 'end' : 'start';
    const dx = clamped > 92 ? -10 : 10;
    const tag = el('text', {
      x: gx + dx,
      y: Math.max(M.t + 16, gyNew - 12),
      fill: '#0f172a',
      'font-size': 12.5,
      'font-weight': 700,
      'text-anchor': anchor,
      stroke: '#fff',
      'stroke-width': 4,
      'paint-order': 'stroke',
    });
    tag.textContent = `${labelPrefix} ${km.toFixed(1)}km：旧¥${fo} → 新¥${fn} (${diff > 0 ? '+' + diff : '不变'})`;
    markerG.appendChild(tag);

    readout.innerHTML = `${km.toFixed(1)} km · 旧 <b>¥${fo}</b> → 新 <b style="color:#c83e2b">¥${fn}</b>（${
      diff > 0 ? `+¥${diff}` : '不变'
    }）`;
  }

  slider.addEventListener('input', () => {
    renderPoint(Number(slider.value), '试算');
  });

  renderPoint(24, '峰值区间');

  return {
    setRouteKm(km, routeName) {
      if (km == null) return;
      slider.value = String(Math.min(125, Math.max(1, km)).toFixed(1));
      renderPoint(km, routeName || '当前行程');
    },
  };
}
