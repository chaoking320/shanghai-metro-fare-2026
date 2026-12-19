/**
 * 右侧单程结果拆解卡：
 *  - 未选站：新政 3 条核心要点 + 使用引导
 *  - 仅选起点：全网涨跌雷达摘要（不涨站数 / +1 / +2 / +3 重灾区代表站）
 *  - 选定起终点：旧→新对比 + 换乘拆解 + 边界校准提示 + 提前1站省钱彩蛋 + 虚拟换乘红利 + 分享入口
 */
import { checkBoundary } from '../core/fareEngine.js';

const OFFICIAL_VERIFY_URL = 'https://service.shmetro.com/cphc/index.htm';
const HOT_ORIGINS = ['人民广场', '徐家汇', '陆家嘴'];

export function renderResultCard(
  mountEl,
  {
    data,
    originId,
    destId,
    djk,
    route,
    routeVariant = 'shortest',
    earlyExit,
    radarMode = 'circle',
    circleBudget = 5,
    circleStats = null,
    circleCompareOld = false,
    onSwitchDest,
    onClearDest,
    onSelectRouteVariant,
    onPickHotOrigin,
    onOpenShare,
    onOpenCircleShare,
    onCopyCircleLink,
    onJumpToCalc,
  }
) {
  // 1. 市域/磁浮专属站提示
  const oSt = originId != null ? data.stations[originId] : null;
  const dSt = destId != null ? data.stations[destId] : null;
  if ((oSt && oSt.reg === 0) || (dSt && dSt.reg === 0)) {
    const target = oSt && oSt.reg === 0 ? oSt : dSt;
    mountEl.innerHTML = `
      <div class="res-card">
        <div class="res-empty">
          <h3>${target.n} · 市域/磁浮专属站</h3>
          <p>该站仅接入<b>市域机场线</b>或<b>磁浮线</b>，不在 2026 年 12 月 1 日常规地铁调价范围内，仍按原线独立计价。</p>
          <div class="notice-box blue">
            若从市域机场线换乘常规地铁，市域段维持原票价不变，常规地铁段按新阶梯计费，且全网<b>满 90 元享 9 折</b>已覆盖市域机场线。
          </div>
        </div>
      </div>
    `;
    return;
  }

  // 2. 未选任何站点
  if (!oSt) {
    if (radarMode === 'circle') {
      mountEl.innerHTML = `
        <div class="res-card res-empty">
          <h3>🎯 上海地铁「3/4/5/6 元通勤圈」</h3>
          <p>点击左侧线网图任意车站，只高亮显示从该站出发、<b>按路网实际计费里程</b>在预算内可达的全部地铁站。</p>
          <div class="est-warn-pill">
            <span>⚠️ 按拓扑路网估算，个别压线站可能 ±1 元偏差</span>
            <a href="${OFFICIAL_VERIFY_URL}" target="_blank" rel="noopener noreferrer">官方核准 ↗</a>
          </div>
          <div class="hot-inline-row">
            <span class="hot-inline-lbl">快捷试看：</span>
            ${HOT_ORIGINS.map(
              (name, idx) =>
                `${idx > 0 ? '<span class="hot-inline-sep">·</span>' : ''}<button type="button" class="hot-inline-link" data-hot-name="${name}">${name}</button>`
            ).join('')}
          </div>
          <div class="fact-list" style="margin-top:12px">
            <div class="fact-item">
              <strong>为什么不是地图上的直线距离？</strong>
              <span>12 公里指实际地铁乘车路径累计里程（含换乘绕行），与以圆心画直线圆截然不同；切到「真实地理地图」可同屏对比直线参考圆。</span>
            </div>
            <div class="fact-item">
              <strong>5 元档（≤12km）覆盖全网约 45% 通勤客流</strong>
              <span>支持一键切换 3/4/5/6/7/8 元预算档位，还能开启「对比调价前」查看涨价后哪些站点失守。</span>
            </div>
          </div>
        </div>
      `;
      mountEl.querySelectorAll('[data-hot-name]').forEach((btn) => {
        btn.addEventListener('click', () => onPickHotOrigin?.(btn.dataset.hotName));
      });
      return;
    }

    mountEl.innerHTML = `
      <div class="res-card res-empty">
        <h3>点选任意车站，立即启动调价雷达</h3>
        <p>在左侧线网图点击车站，或直接在顶部搜索起点站，全网 415 个常规地铁站会立刻按涨跌幅度染色。</p>
        <div class="fact-list">
          <div class="fact-item">
            <strong>0–4 公里一分不涨，6–8 公里也持平</strong>
            <span>起乘仍为 3 元；短途 4km 内与 6–8km 档新旧票价同为 3 元、4 元。</span>
          </div>
          <div class="fact-item">
            <strong>23–26 公里是最大涨幅区间（+3 元 / +60%）</strong>
            <span>旧规则 5 元档（16–26km）在新规中被拆成 7 元、8 元两档，跨区通勤最明显。</span>
          </div>
          <div class="fact-item">
            <strong>真正省钱看「满 90 享 9 折」与「计次票」</strong>
            <span>45 次计次票 210 元（合 4.67 元/次），单程 5 元以上的高频通勤族必买。</span>
          </div>
        </div>
      </div>
    `;
    return;
  }

  // 3. 仅选起点站 -> 通勤圈战报 或 全网雷达摘要
  if (!dSt || !route) {
    if (radarMode === 'circle' && circleStats) {
      const totalReach = Math.max(1, circleStats.newReachableCount);
      const shrinkLabel =
        circleStats.shrunkCount > 0
          ? `-${circleStats.shrunkCount} 站`
          : '0 站';
      const shrinkSub =
        circleStats.shrunkCount > 0
          ? `旧 ${circleStats.oldReachableCount} 站 (-${circleStats.shrunkPct}%)`
          : `较旧规持平`;

      mountEl.innerHTML = `
        <div class="res-card">
          <div class="route-header">
            <div class="route-stations">
              <span style="color:#0284c7">🎯 ${oSt.n} · ≤¥${circleBudget} 通勤圈</span>
            </div>
            <span class="diff-pill same">≤${circleStats.cutoffKm} km</span>
          </div>

          <div class="circle-hero-grid">
            <div class="circle-kpi">
              <div class="circle-kpi-val">${circleStats.newReachableCount}<small style="font-size:12px;font-weight:600"> 站</small></div>
              <div class="circle-kpi-label">全网 ${circleStats.coveragePct}%</div>
            </div>
            <div class="circle-kpi ${circleStats.shrunkCount > 0 ? 'is-shrink' : ''}">
              <div class="circle-kpi-val">${shrinkLabel}</div>
              <div class="circle-kpi-label">${shrinkSub}</div>
            </div>
            <div class="circle-kpi">
              <div class="circle-kpi-val">${circleStats.coveredLines.length}<small style="font-size:12px;font-weight:600"> 条</small></div>
              <div class="circle-kpi-label">覆盖线路</div>
            </div>
          </div>

          <div class="cp-share-actions" style="margin:6px 0 12px">
            <button type="button" class="btn-primary" id="btn-circle-share">📤 晒 ¥${circleBudget} 通勤圈</button>
            <button type="button" class="btn-secondary" id="btn-circle-copy">🔗 复制链接</button>
          </div>

          <div style="font-size:12px;font-weight:700;color:#334155">圈内各票价档分布（按路网计费里程）：</div>
          <div class="circle-tier-bar">
            ${circleStats.byFare
              .filter((b) => b.count > 0)
              .map(
                (b) =>
                  `<div title="¥${b.fare}：${b.count} 站" style="width:${((b.count / totalReach) * 100).toFixed(2)}%;background:${b.color}"></div>`
              )
              .join('')}
          </div>
          <div class="circle-tier-legend">
            ${circleStats.byFare
              .filter((b) => b.count > 0)
              .map(
                (b) =>
                  `<span><i style="background:${b.color}"></i>¥${b.fare} · ${b.count}站</span>`
              )
              .join('')}
          </div>

          ${
            circleStats.farthestStations.length
              ? `
                <div style="font-size:12px;font-weight:700;color:#334155">压线最远可达站（点选查看路线与买票最省）：</div>
                <div class="circle-far-list">
                  ${circleStats.farthestStations
                    .map(
                      (f) => `
                        <button type="button" class="circle-far-btn" data-far-sid="${f.id}">
                          <span class="circle-far-name">
                            <span class="circle-far-dot" style="background:${f.lineColor}"></span>
                            ${f.name}
                          </span>
                          <span class="circle-far-meta">${f.km.toFixed(1)}km · ¥${f.fare}</span>
                        </button>
                      `
                    )
                    .join('')}
                </div>
              `
              : ''
          }

          <div class="est-warn-pill" style="margin-top:12px;margin-bottom:0">
            <span>
              ⚠️ ${
                circleStats.boundaryRiskCount > 0
                  ? `含 <b>${circleStats.boundaryRiskCount}</b> 个 ±0.35km 压线边界站，实测可能 ±1 元偏差`
                  : '按路网拓扑里程估算，边界站实测可能 ±1 元偏差'
              }
            </span>
            <a href="${OFFICIAL_VERIFY_URL}" target="_blank" rel="noopener noreferrer">官方核准 ↗</a>
          </div>
        </div>
      `;

      mountEl.querySelector('#btn-circle-share')?.addEventListener('click', () => onOpenCircleShare?.());
      const copyBtn = mountEl.querySelector('#btn-circle-copy');
      if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
          const ok = await onCopyCircleLink?.();
          copyBtn.textContent = ok ? '已复制链接 ✓' : '已同步地址栏 ✓';
          setTimeout(() => {
            copyBtn.textContent = `🔗 复制链接`;
          }, 1800);
        });
      }
      mountEl.querySelectorAll('[data-far-sid]').forEach((btn) => {
        btn.addEventListener('click', () => onSwitchDest?.(Number(btn.dataset.farSid)));
      });
      return;
    }

    const s = djk.summary;
    const hot3 = [];
    for (let i = 0; i < data.stations.length; i++) {
      if (djk.diffs[i] >= 3 && data.stations[i].t) {
        hot3.push(data.stations[i].n);
        if (hot3.length >= 6) break;
      }
    }
    mountEl.innerHTML = `
      <div class="res-card">
        <div class="route-header">
          <div class="route-stations">
            <span style="color:#0284c7">起点：${oSt.n}</span>
          </div>
          <span class="diff-pill same">全网雷达已激活</span>
        </div>
        <p style="margin:0 0 12px;font-size:13.5px;color:#475569">
          请继续在图上点击或搜索<b>终点站</b>，查看单程精算与月度最优买票方案。
        </p>
        <div class="fact-list">
          <div class="fact-item">
            <strong>从「${oSt.n}」出发到全网 414 站变化分布</strong>
            <span>
              <b style="color:#0f8a5f">不涨 ${s.same} 站</b> ·
              <b style="color:#b45309">+1元 ${s.plus1} 站</b> ·
              <b style="color:#ea580c">+2元 ${s.plus2} 站</b> ·
              <b style="color:#dc2626">+3元 ${s.plus3} 站</b>
            </span>
          </div>
          ${
            hot3.length
              ? `<div class="fact-item">
                  <strong>+3 元重灾区代表枢纽</strong>
                  <span>${hot3.join('、')} 等（约 23–26km 及中长跨区区间）</span>
                </div>`
              : ''
          }
          <div class="fact-item">
            <strong>全网最远可达新票价</strong>
            <span>最高 ¥${s.maxNew}（约 ${s.maxKm.toFixed(1)} km）</span>
          </div>
        </div>
      </div>
    `;
    return;
  }

  // 4. 起终点均已选定
  const pct = Math.round((route.diff / route.oldFare) * 100);
  const boundary = checkBoundary(route.km);
  const shortestSegments = route._shortestSegments || route.segments;
  const shortestPath = route._shortestPath || route.path;
  const transferCount = Math.max(0, shortestSegments.length - 1);

  const renderSegPills = (segs) =>
    segs
      .map(
        (seg) =>
          `<span class="line-pill" style="background:${seg.color}">${seg.lineName.replace('号线', '线')}</span>`
      )
      .join('<span class="route-arrow">→</span>');

  const segHtml = renderSegPills(shortestSegments);

  const fewer = route.fewerTransferRoute;
  const activeVariant = fewer && routeVariant === 'fewer' ? 'fewer' : 'shortest';
  const routeMetaHtml = fewer
    ? `
      <div class="route-meta">
        <button type="button" class="route-choice-card ${activeVariant === 'shortest' ? 'is-active' : ''}" data-variant="shortest">
          <div class="route-choice-head">
            <span>最短计费里程约 <b>${route.km.toFixed(1)} km</b> · 途径 <b>${shortestPath.length - 1}</b> 站 · ${
              transferCount === 0 ? '直达免换乘' : `换乘 ${transferCount} 次`
            }</span>
            <span class="route-choice-badge">${activeVariant === 'shortest' ? '当前线路图' : '点击切图'}</span>
          </div>
          <div class="seg-path">${segHtml}</div>
        </button>
        <button type="button" class="route-choice-card ${activeVariant === 'fewer' ? 'is-active' : ''}" data-variant="fewer">
          <div class="route-choice-head">
            <span><strong>少换乘备选（同价 ¥${route.newFare}）</strong>：${
              fewer.transferCount === 0 ? '直达免换乘' : `仅换乘 ${fewer.transferCount} 次`
            } · 约 <b>${fewer.km.toFixed(1)} km</b>（多绕 ${fewer.extraKm.toFixed(1)} km 仍按最短里程计费）</span>
            <span class="route-choice-badge">${activeVariant === 'fewer' ? '当前线路图' : '点击切图'}</span>
          </div>
          <div class="seg-path">${renderSegPills(fewer.segments)}</div>
        </button>
      </div>
    `
    : `
      <div class="route-meta">
        <div>最短计费里程约 <b>${route.km.toFixed(1)} km</b> · 途径 <b>${shortestPath.length - 1}</b> 站 · ${
          transferCount === 0 ? '直达免换乘' : `换乘 ${transferCount} 次`
        }</div>
        <div class="seg-path">${segHtml}</div>
      </div>
    `;

  const vtHtml = route.virtualTransferHits
    .map(
      (vt) => `
      <div class="notice-box blue">
        <strong>虚拟换乘红利 · ${vt.station.n}站</strong><br/>
        路径在此从 ${vt.fromLine} 换乘 ${vt.toLine}。12 月 1 日起启用虚拟换乘（30 分钟内出站重进连续计费）：
        不再按两段分计（原两段合计约 ¥${vt.oldSplitFare}），连续计费只需 <b>¥${vt.newThroughFare}</b>${
        vt.saved > 0 ? `，单程直接少花 <b>¥${vt.saved}</b>` : ''
      }。
      </div>
    `
    )
    .join('');

  const earlyHtml = earlyExit
    ? `
      <div class="notice-box green">
        <strong>省钱彩蛋 · 提前 ${earlyExit.stopsBefore} 站下车少花 ¥${earlyExit.save}</strong><br/>
        若在「<b>${earlyExit.station.n}</b>」下车（距终点直线约 ${earlyExit.walkKm.toFixed(2)} km，${
        earlyExit.walkKm <= 2.2 ? '步行/骑行可达' : '适合骑行/顺路接驳'
      }），里程降至 ${earlyExit.km.toFixed(1)} km，新票价仅 <b>¥${earlyExit.fare}</b>！
        <div>
          <button type="button" class="notice-action" id="btn-switch-early" data-sid="${earlyExit.station.id}">
            切换对比到 ${earlyExit.station.n}
          </button>
        </div>
      </div>
    `
    : '';

  const boundaryHtml = boundary.near
    ? `
      <div class="notice-box amber">
        <strong>阶梯边界提示</strong>：估算最短里程 ${route.km.toFixed(2)} km 非常接近 ${
        boundary.cutoff
      } km 分界线，实际闸机可能因轨道精确米数出现 ±1 元差异，出行前建议在 Metro 大都会核对一次。
      </div>
    `
    : '';

  mountEl.innerHTML = `
    <div class="res-card">
      ${
        radarMode === 'circle'
          ? `<button type="button" class="circle-back-btn" id="btn-back-circle">← 返回「${oSt.n}」¥${circleBudget} 通勤圈</button>`
          : ''
      }
      <div class="route-header">
        <div class="route-stations">
          <span>${oSt.n}</span>
          <span class="route-arrow">→</span>
          <span>${dSt.n}</span>
        </div>
        <span class="diff-pill ${route.diff > 0 ? 'up' : 'same'}">
          ${route.diff > 0 ? `涨 ¥${route.diff} (+${pct}%)` : '一分没涨'}
        </span>
      </div>

      <div class="fare-hero">
        <div>
          <div class="fare-box-label">调价前（旧规）</div>
          <div class="fare-box-val old">¥${route.oldFare}</div>
        </div>
        <div class="route-arrow" style="font-size:20px">→</div>
        <div>
          <div class="fare-box-label">12.01 起（新规）</div>
          <div class="fare-box-val ${route.diff > 0 ? 'new' : 'same'}">¥${route.newFare}</div>
        </div>
      </div>

      ${
        route.isVerifiedOverride || route.overrideReason
          ? `<div class="est-verified-pill">✅ 已按官方实测票价核准${
              route.overrideReason ? `（${route.overrideReason}）` : ''
            }</div>`
          : `<div class="est-warn-pill">
              <span>⚠️ 拓扑估算票价，边界/跨线站可能偏差 ±1 元</span>
              <a href="${OFFICIAL_VERIFY_URL}" target="_blank" rel="noopener noreferrer">官方核准 ↗</a>
            </div>`
      }

      <div class="cp-share-actions" style="margin:10px 0 12px">
        <button type="button" class="btn-primary" id="btn-jump-calc">用 ¥${route.newFare} 算最省买法 →</button>
        <button type="button" class="btn-secondary" id="btn-open-share">📤 分享调价海报</button>
      </div>

      ${routeMetaHtml}

      ${earlyHtml}
      ${vtHtml}
      ${boundaryHtml}
    </div>
  `;

  const backBtn = mountEl.querySelector('#btn-back-circle');
  if (backBtn && onClearDest) {
    backBtn.addEventListener('click', onClearDest);
  }
  const earlyBtn = mountEl.querySelector('#btn-switch-early');
  if (earlyBtn) {
    earlyBtn.addEventListener('click', () => onSwitchDest(Number(earlyBtn.dataset.sid)));
  }
  const jumpBtn = mountEl.querySelector('#btn-jump-calc');
  if (jumpBtn && onJumpToCalc) {
    jumpBtn.addEventListener('click', onJumpToCalc);
  }
  const shareBtn = mountEl.querySelector('#btn-open-share');
  if (shareBtn) {
    shareBtn.addEventListener('click', onOpenShare);
  }
  if (onSelectRouteVariant) {
    mountEl.querySelectorAll('.route-choice-card[data-variant]').forEach((btn) => {
      btn.addEventListener('click', () => onSelectRouteVariant(btn.dataset.variant));
    });
  }
}
