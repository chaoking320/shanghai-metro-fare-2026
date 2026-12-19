/**
 * 纯前端 Canvas 一键生成并导出「我的 2026 上海地铁周期购票账单」及「N 元通勤圈」分享海报
 */
import qrcode from 'qrcode-generator';
import { circleTierColor } from '../core/commuteCircle.js';
const SITE_QR_MATRIX = [
  '11111110010101001111101111111',
  '10000010100010111011101000001',
  '10111010010101101010101011101',
  '10111010011101110010001011101',
  '10111010111000100001001011101',
  '10000010010111000001101000001',
  '11111110101010101010101111111',
  '00000000001101101111000000000',
  '10101010001010110100100010010',
  '11110100100010110000111001001',
  '00101011001101000010010000111',
  '00111001000000010111001100010',
  '01010010011110001101101101011',
  '01111000110001011110111001001',
  '01010010000010111000010011011',
  '10110001100101101101011001010',
  '11100110011010110101011101011',
  '00100101100000110100101001101',
  '10101011111111000000101110011',
  '01010100011010010110101001010',
  '10010111111100001111111110000',
  '00000000101101011001100010111',
  '11111110011000111101101011011',
  '10000010000001101110100011010',
  '10111010101110110010111110010',
  '10111010001011110000000110100',
  '10111010111010000100100111001',
  '10000010011011010001111000010',
  '11111110110100001001101100011',
];

export function buildQrMatrix(qrUrl) {
  const fallback = () => SITE_QR_MATRIX.map((row) => [...row].map((ch) => ch === '1'));
  if (!qrUrl || typeof qrUrl !== 'string') return fallback();
  try {
    const qr = qrcode(0, 'M');
    qr.addData(qrUrl);
    qr.make();
    const n = qr.getModuleCount();
    const matrix = [];
    for (let r = 0; r < n; r++) {
      const row = [];
      for (let c = 0; c < n; c++) {
        row.push(qr.isDark(r, c));
      }
      matrix.push(row);
    }
    return matrix;
  } catch {
    return fallback();
  }
}

function drawQrCode(ctx, x, y, boxSize, qrUrl = '') {
  roundRect(ctx, x, y, boxSize, boxSize, 12, '#FFFFFF', '#E2E8F0');
  const matrix = buildQrMatrix(qrUrl);
  const n = matrix.length;
  const pad = 2; // 2-module quiet zone
  const cell = Math.max(1, Math.floor(boxSize / (n + pad * 2)));
  const qrSize = cell * n;
  const ox = x + Math.round((boxSize - qrSize) / 2);
  const oy = y + Math.round((boxSize - qrSize) / 2);
  ctx.fillStyle = '#0F172A';
  for (let r = 0; r < n; r++) {
    const row = matrix[r];
    for (let c = 0; c < n; c++) {
      if (row[c]) {
        ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
      }
    }
  }
}

export function drawShareCard(canvas, { originName, destName, route, cycleRes, cycleState, qrUrl = '', includeParams = true }) {
  const W = 720;
  const H = 1016;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#F6F7FA';
  ctx.fillRect(0, 0, W, H);

  // 顶部深色主题条
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, W, 186);

  // 同源朱砂印章 Logo 徽记
  roundRect(ctx, W - 104, 38, 56, 56, 14, '#C83E2B', null);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(W - 91, 80);
  ctx.lineTo(W - 91, 56);
  ctx.lineTo(W - 76, 70);
  ctx.lineTo(W - 61, 56);
  ctx.lineTo(W - 61, 80);
  ctx.stroke();

  ctx.fillStyle = '#FCA5A5';
  ctx.font = 'bold 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('SHANGHAI METRO · 2026.12.01 周期购票账单', 48, 56);

  const title = originName && destName ? `${originName} → ${destName}` : `单程 ¥${cycleState.primaryOld} → ¥${cycleState.primaryNew}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 38px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(title, 48, 114, W - 170);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '20px "PingFang SC", "Microsoft YaHei", sans-serif';
  const sub = route
    ? `估算最短计费里程 ${route.km.toFixed(1)} km · 途径 ${route.path.length - 1} 站`
    : `测算周期：${cycleRes.startDate} 至 ${cycleRes.endDate}（激活当日+30自然日·覆盖31日）`;
  ctx.fillText(sub, 48, 154);

  // 卡片 1：单程对比
  const oldF = route ? route.oldFare : cycleState.primaryOld;
  const newF = route ? route.newFare : cycleState.primaryNew;
  const diff = newF - oldF;

  roundRect(ctx, 40, 214, W - 80, 200, 18, '#FFFFFF', '#E2E8F0');
  ctx.fillStyle = '#64748B';
  ctx.font = 'bold 20px "PingFang SC", sans-serif';
  ctx.fillText('单程票价变化', 72, 258);

  ctx.fillStyle = '#475569';
  ctx.font = 'bold 62px Consolas, monospace';
  ctx.fillText(`¥${oldF}`, 72, 342);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '38px sans-serif';
  ctx.fillText('→', 220, 338);

  ctx.fillStyle = diff > 0 ? '#C83E2B' : '#0F8A5F';
  ctx.font = 'bold 66px Consolas, monospace';
  ctx.fillText(`¥${newF}`, 285, 342);

  const badgeTxt = diff > 0 ? `每次多 ¥${diff}` : '一分未涨';
  roundRect(ctx, 460, 292, 188, 54, 27, diff > 0 ? '#FEF2F2' : '#ECFDF5', diff > 0 ? '#FECACA' : '#A7F3D0');
  ctx.fillStyle = diff > 0 ? '#C83E2B' : '#0F8A5F';
  ctx.font = 'bold 24px "PingFang SC", sans-serif';
  ctx.fillText(badgeTxt, 488, 327);

  ctx.fillStyle = '#475569';
  ctx.font = '19px "PingFang SC", sans-serif';
  ctx.fillText(
    route ? `推荐路线：${route.segments.map((s) => s.lineName).join(' → ')}` : `周期起止：${cycleRes.startDate} ~ ${cycleRes.endDate}`,
    72,
    392
  );

  // 卡片 2：周期日历最优买票方案
  roundRect(ctx, 40, 438, W - 80, 396, 18, '#FFFFFF', '#E2E8F0');
  ctx.fillStyle = '#64748B';
  ctx.font = 'bold 20px "PingFang SC", sans-serif';
  ctx.fillText(
    `${cycleRes.startDate} ~ ${cycleRes.endDate}（${cycleRes.commuteDaysCount} 个通勤日 / ${cycleRes.totalTrips} 次）`,
    72,
    484
  );

  roundRect(ctx, 72, 510, W - 144, 130, 14, '#ECFDF5', '#A7F3D0');
  ctx.fillStyle = '#065F46';
  ctx.font = 'bold 26px "PingFang SC", sans-serif';
  ctx.fillText(`推荐方案：${cycleRes.best.name}`, 96, 558);
  ctx.font = 'bold 42px Consolas, monospace';
  ctx.fillText(`¥${cycleRes.best.cost.toFixed(1).replace(/\.0$/, '')} / 周期`, 96, 614);

  ctx.fillStyle = '#334155';
  ctx.font = '20px "PingFang SC", sans-serif';
  const paygHint = cycleRes.saveVsPayg > 0
    ? `推荐省 ¥${cycleRes.saveVsPayg.toFixed(1).replace(/\.0$/, '')}`
    : '当前最优';
  ctx.fillText(
    `· 直接刷码（满90跨月清零）：¥${cycleRes.newPayAsYouGo.toFixed(1).replace(/\.0$/, '')}（${paygHint}）`,
    72,
    684
  );
  const deltaOld = cycleRes.deltaVsOldActual;
  ctx.fillText(
    `· 对比旧规实际（含满70打9折 ¥${cycleRes.oldActual.toFixed(1).replace(/\.0$/, '')}）：${
      deltaOld > 0
        ? `多花 ¥${deltaOld.toFixed(1).replace(/\.0$/, '')}`
        : deltaOld < 0
        ? `少花 ¥${Math.abs(deltaOld).toFixed(1).replace(/\.0$/, '')}`
        : '持平'
    }`,
    72,
    726
  );
  ctx.fillStyle = '#64748B';
  ctx.font = '18px "PingFang SC", sans-serif';
  const holText = cycleRes.holidaysInCycle.length
    ? `周期内含节假日/调休：${cycleRes.holidaysInCycle.join('、')}`
    : '计次票与满 90 元优惠不可叠加，请按实际周期灵活选择。';
  ctx.fillText(holText, 72, 774);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 21px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(
    includeParams ? '扫码还原我的同款省钱方案' : '扫码免费测算你的上海地铁省钱方案',
    48,
    886
  );

  ctx.fillStyle = '#0369A1';
  ctx.font = 'bold 19px Consolas, "PingFang SC", sans-serif';
  ctx.fillText('metro.shanyiai.site · 上海地铁 2026 票价助手', 48, 922);

  ctx.fillStyle = '#64748B';
  ctx.font = '16px "PingFang SC", sans-serif';
  ctx.fillText('依据：沪交财〔2026〕477 号 · 实际请以 Metro 大都会为准', 48, 956);

  drawQrCode(ctx, W - 186, 846, 146, qrUrl);
}

export function drawCircleShareCard(canvas, { data, originSt, djk, budget, stats, compareOld = false, qrUrl = '', includeParams = true }) {
  const W = 720;
  const H = 1060;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#F6F7FA';
  ctx.fillRect(0, 0, W, H);

  // 顶部深色主题条
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, W, 174);

  // 同源朱砂印章 Logo 徽记
  roundRect(ctx, W - 104, 34, 56, 56, 14, '#C83E2B', null);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(W - 91, 76);
  ctx.lineTo(W - 91, 52);
  ctx.lineTo(W - 76, 66);
  ctx.lineTo(W - 61, 52);
  ctx.lineTo(W - 61, 76);
  ctx.stroke();

  ctx.fillStyle = '#7DD3FC';
  ctx.font = 'bold 19px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`SHANGHAI METRO · 2026.12.01「${budget} 元通勤圈」`, 48, 52);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 36px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`从「${originSt.n}」出发 · ${budget} 元能坐多远？`, 48, 108, W - 170);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '18px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`按地铁路网实际计费里程 ≤${stats.cutoffKm} km（非直线距离）`, 48, 146);

  // 中央通勤圈矢量图卡片
  const mapX = 40;
  const mapY = 198;
  const mapW = W - 80;
  const mapH = 446;
  roundRect(ctx, mapX, mapY, mapW, mapH, 18, '#FFFFFF', '#E2E8F0');

  // 浅点阵底纹
  ctx.fillStyle = '#CBD5E1';
  for (let gx = mapX + 24; gx < mapX + mapW - 12; gx += 28) {
    for (let gy = mapY + 24; gy < mapY + mapH - 12; gy += 28) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 计算归一化坐标包围盒
  const visIds = new Set(stats.reachableIds);
  if (compareOld) {
    for (const lid of stats.lostIds) visIds.add(lid);
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const sid of visIds) {
    const s = data.stations[sid];
    if (!s) continue;
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.y > maxY) maxY = s.y;
  }
  const spanX = Math.max(120, maxX - minX);
  const spanY = Math.max(120, maxY - minY);
  const pad = 42;
  const scale = Math.min((mapW - pad * 2) / spanX, (mapH - pad * 2) / spanY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const mapCx = mapX + mapW / 2;
  const mapCy = mapY + mapH / 2;
  const toCanvas = (s) => [mapCx + (s.x - cx) * scale, mapCy + (s.y - cy) * scale];

  ctx.save();
  ctx.beginPath();
  ctx.rect(mapX + 4, mapY + 4, mapW - 8, mapH - 8);
  ctx.clip();

  // 对比模式：失守虚线边
  if (compareOld && stats.lostEdges.length > 0) {
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.55)';
    for (const e of stats.lostEdges) {
      const s1 = data.stations[e.u];
      const s2 = data.stations[e.v];
      if (!s1 || !s2) continue;
      const [x1, y1] = toCanvas(s1);
      const [x2, y2] = toCanvas(s2);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 可达子网边段
  ctx.lineCap = 'round';
  for (const e of stats.reachableEdges) {
    const s1 = data.stations[e.u];
    const s2 = data.stations[e.v];
    if (!s1 || !s2) continue;
    const [x1, y1] = toCanvas(s1);
    const [x2, y2] = toCanvas(s2);
    ctx.strokeStyle = e.color;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // 失守站点
  if (compareOld) {
    for (const sid of stats.lostIds) {
      const s = data.stations[sid];
      if (!s) continue;
      const [px, py] = toCanvas(s);
      ctx.beginPath();
      ctx.arc(px, py, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = '#FFF1F2';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#EF4444';
      ctx.stroke();
    }
  }

  // 可达站点
  for (const sid of stats.reachableIds) {
    if (sid === originSt.id) continue;
    const s = data.stations[sid];
    if (!s) continue;
    const [px, py] = toCanvas(s);
    ctx.beginPath();
    ctx.arc(px, py, s.t ? 4.8 : 3.6, 0, Math.PI * 2);
    ctx.fillStyle = circleTierColor(djk.newFares[sid]);
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
  }

  // 起点脉冲圈 & 胶囊
  const [ox, oy] = toCanvas(originSt);
  ctx.beginPath();
  ctx.arc(ox, oy, 15, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(2, 132, 199, 0.18)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ox, oy, 7.5, 0, Math.PI * 2);
  ctx.fillStyle = '#0284C7';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  // 关键最远站名防重叠标注（最多 6 个）
  const placed = [[ox, oy]];
  ctx.font = 'bold 13px "PingFang SC", sans-serif';
  for (const f of stats.farthestStations) {
    const s = data.stations[f.id];
    if (!s) continue;
    const [fx, fy] = toCanvas(s);
    if (placed.some(([px, py]) => Math.hypot(fx - px, fy - py) < 58)) continue;
    placed.push([fx, fy]);
    const tx = Math.min(mapX + mapW - 76, Math.max(mapX + 14, fx + 7));
    const ty = Math.min(mapY + mapH - 14, Math.max(mapY + 24, fy - 6));
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.strokeText(f.name, tx, ty);
    ctx.fillStyle = '#0F172A';
    ctx.fillText(f.name, tx, ty);
  }
  ctx.restore();

  // 下方 3 格战报卡
  const cardY = 666;
  const kpiW = (W - 80 - 24) / 3;
  const kpis = [
    { val: `${stats.newReachableCount} 站`, sub: `占全网 ${stats.coveragePct}%`, bg: '#F0F9FF', bd: '#BAE6FD', col: '#0369A1' },
    {
      val: stats.shrunkCount > 0 ? `-${stats.shrunkCount} 站` : '0 站',
      sub: stats.shrunkCount > 0 ? `旧 ¥${budget} 可达 ${stats.oldReachableCount} 站` : '较调价前持平',
      bg: stats.shrunkCount > 0 ? '#FFF1F2' : '#ECFDF5',
      bd: stats.shrunkCount > 0 ? '#FECDD3' : '#A7F3D0',
      col: stats.shrunkCount > 0 ? '#BE123C' : '#065F46',
    },
    { val: `${stats.coveredLines.length} 条`, sub: `覆盖地铁线路`, bg: '#FFFFFF', bd: '#E2E8F0', col: '#0F172A' },
  ];
  kpis.forEach((k, idx) => {
    const kx = 40 + idx * (kpiW + 12);
    roundRect(ctx, kx, cardY, kpiW, 96, 14, k.bg, k.bd);
    ctx.fillStyle = k.col;
    ctx.font = 'bold 28px "PingFang SC", sans-serif';
    ctx.fillText(k.val, kx + 18, cardY + 46);
    ctx.fillStyle = '#64748B';
    ctx.font = '15px "PingFang SC", sans-serif';
    ctx.fillText(k.sub, kx + 18, cardY + 76);
  });

  // 压线最远站摘要
  roundRect(ctx, 40, 780, W - 80, 90, 14, '#FFFFFF', '#E2E8F0');
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 17px "PingFang SC", sans-serif';
  ctx.fillText(`¥${budget} 内压线最远可达：`, 62, 816);
  ctx.fillStyle = '#0F172A';
  ctx.font = '18px "PingFang SC", sans-serif';
  const top3Txt = stats.farthestStations
    .slice(0, 3)
    .map((f) => `${f.name} (${f.km.toFixed(1)}km)`)
    .join(' · ') || '暂无';
  ctx.fillText(top3Txt, 62, 850, W - 124);

  // 底部二维码与免责提示
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 21px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(
    includeParams ? `扫码直达「${originSt.n} · ${budget} 元通勤圈」` : `扫码测测你的「${budget} 元通勤圈」`,
    48,
    926
  );

  ctx.fillStyle = '#0369A1';
  ctx.font = 'bold 18px Consolas, "PingFang SC", sans-serif';
  ctx.fillText('metro.shanyiai.site · 上海地铁 2026 新票价助手', 48, 960);

  ctx.fillStyle = '#9A3412';
  ctx.font = '15px "PingFang SC", sans-serif';
  ctx.fillText('※ 基于拓扑路网里程估算，边界站可能 ±1 元偏差，以 Metro 大都会为准', 48, 994);

  drawQrCode(ctx, W - 186, 888, 146, qrUrl);
}

function roundRect(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}
