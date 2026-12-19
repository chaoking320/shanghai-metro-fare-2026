/**
 * 个人通勤账本优化器（含旧满70打9折 / 新满90打9折 / 4档计次票 / 混合最优解）
 */
import { optimizeCommute } from '../core/fareEngine.js';

export function createCommuteLedger(mountEl, { onResultUpdate }) {
  const state = {
    primaryOld: 5,
    primaryNew: 7,
    primaryTrips: 44,
    routeLabel: '默认参考（20km 跨区通勤）',
    useSecondary: false,
    secondaryOld: 3,
    secondaryNew: 4,
    secondaryTrips: 8,
  };

  mountEl.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>我的通勤账本：30 天怎么买票最省？</h2>
        <p id="ledger-route-desc">已同步当前查询路线；可自由拖动乘车次数，自动对比满 90 打 9 折、计次票及「计次票+散票」混合最优解。</p>
      </div>
    </div>

    <div class="ledger-controls">
      <div class="ctrl-block">
        <label><span>主通勤单程新票价（旧→新）</span><span id="lbl-pfare">¥5 → ¥7</span></label>
        <input type="range" id="in-pnew" min="3" max="15" step="1" value="7" />
        <div style="font-size:12px;color:#64748b;margin-top:4px">可在上方查站自动带入，或直接拖动单程票价试算</div>
      </div>

      <div class="ctrl-block">
        <label><span>30 天主通勤乘次（含往返）</span><span id="lbl-ptrips">44 次</span></label>
        <input type="range" id="in-ptrips" min="10" max="100" step="1" value="44" />
        <div class="quick-pills">
          <button type="button" class="quick-pill" data-trips="26">每周3天(26次)</button>
          <button type="button" class="quick-pill active" data-trips="44">双休全勤(44次)</button>
          <button type="button" class="quick-pill" data-trips="56">高频(56次)</button>
          <button type="button" class="quick-pill" data-trips="70">超高频(70次)</button>
        </div>
      </div>

      <div class="ctrl-block">
        <label>
          <span>叠加第二条常用路线（如周末出行）</span>
          <input type="checkbox" id="chk-sec" style="width:16px;height:16px;accent-color:#c83e2b" />
        </label>
        <div id="sec-panel" style="display:none;margin-top:6px;font-size:12.5px">
          <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px">
            <span>新单程 ¥</span>
            <input type="number" id="in-snew" min="3" max="15" value="4" style="width:54px;padding:3px 6px;border:1px solid #cbd5e1;border-radius:6px" />
            <span>次数</span>
            <input type="number" id="in-strips" min="1" max="40" value="8" style="width:54px;padding:3px 6px;border:1px solid #cbd5e1;border-radius:6px" />
          </div>
        </div>
        <div style="font-size:12px;color:#64748b;margin-top:4px">有第二条路线时，系统会优先用计次票抵扣高价行程</div>
      </div>
    </div>

    <div class="ledger-summary" id="ledger-summary"></div>

    <div class="ledger-table-wrap">
      <table class="ledger-table">
        <thead>
          <tr>
            <th>购票方案</th>
            <th>30天实际支出</th>
            <th>折合单次</th>
            <th>对比新规直接刷码</th>
            <th>说明</th>
          </tr>
        </thead>
        <tbody id="ledger-tbody"></tbody>
      </table>
    </div>

    <div class="tips-grid" id="ledger-tips"></div>
  `;

  const inPNew = mountEl.querySelector('#in-pnew');
  const inPTrips = mountEl.querySelector('#in-ptrips');
  const chkSec = mountEl.querySelector('#chk-sec');
  const secPanel = mountEl.querySelector('#sec-panel');
  const inSNew = mountEl.querySelector('#in-snew');
  const inSTrips = mountEl.querySelector('#in-strips');

  function render() {
    mountEl.querySelector('#lbl-pfare').textContent = `¥${state.primaryOld} → ¥${state.primaryNew}`;
    mountEl.querySelector('#lbl-ptrips').textContent = `${state.primaryTrips} 次`;
    mountEl.querySelector('#ledger-route-desc').textContent = `当前测算基于：${state.routeLabel}`;

    const res = optimizeCommute({
      primaryOld: state.primaryOld,
      primaryNew: state.primaryNew,
      primaryTrips: state.primaryTrips,
      secondaryOld: state.useSecondary ? state.secondaryOld : 0,
      secondaryNew: state.useSecondary ? state.secondaryNew : 0,
      secondaryTrips: state.useSecondary ? state.secondaryTrips : 0,
    });

    if (onResultUpdate) onResultUpdate(res, state);

    const deltaOld = res.deltaVsOldActual;
    const summaryEl = mountEl.querySelector('#ledger-summary');
    summaryEl.innerHTML = `
      <div class="sum-box winner">
        <div class="k">全局最优购票方案</div>
        <div class="v" style="color:#0f8a5f">¥${res.best.cost.toFixed(1).replace(/\.0$/, '')}</div>
        <div class="d"><b>${res.best.name}</b> · 比直接刷码省 ¥${res.saveVsPayg.toFixed(1).replace(/\.0$/, '')}</div>
      </div>
      <div class="sum-box">
        <div class="k">新规直接刷码（满90打9折）</div>
        <div class="v">¥${res.newPayAsYouGo.toFixed(1).replace(/\.0$/, '')}</div>
        <div class="d">全价 ¥${res.newFull}，累计满 90 元后享 9 折</div>
      </div>
      <div class="sum-box">
        <div class="k">旧规实际月支出（含满70打9折）</div>
        <div class="v" style="color:#475569">¥${res.oldActual.toFixed(1).replace(/\.0$/, '')}</div>
        <div class="d">按最优买法对比旧规实际 <b>${
          deltaOld > 0
            ? `多花 ¥${deltaOld.toFixed(1).replace(/\.0$/, '')}`
            : deltaOld < 0
            ? `少花 ¥${Math.abs(deltaOld).toFixed(1).replace(/\.0$/, '')}`
            : '持平'
        }</b></div>
      </div>
    `;

    const tbody = mountEl.querySelector('#ledger-tbody');
    tbody.innerHTML = res.sortedPlans
      .map((p, idx) => {
        const isBest = idx === 0;
        const unit = (p.cost / res.totalTrips).toFixed(2);
        const save = Math.round((res.newPayAsYouGo - p.cost) * 10) / 10;
        return `
          <tr class="${isBest ? 'is-best' : ''}">
            <td><b>${p.name}</b>${isBest ? '<span class="best-tag">最省</span>' : ''}</td>
            <td style="font-family:var(--mono);font-weight:700">¥${p.cost.toFixed(1).replace(/\.0$/, '')}</td>
            <td style="font-family:var(--mono)">¥${unit}</td>
            <td style="color:${save > 0 ? '#0f8a5f' : save < 0 ? '#dc2626' : '#64748b'};font-weight:600">
              ${save > 0 ? `省 ¥${save}` : save < 0 ? `多 ¥${Math.abs(save)}` : '基准'}
            </td>
            <td style="color:#475569;font-size:12.5px">${p.detail}</td>
          </tr>
        `;
      })
      .join('');

    const oneDayBreakEven = Math.ceil(24 / state.primaryNew);
    const threeDayBreakEven = Math.ceil(60 / state.primaryNew);

    mountEl.querySelector('#ledger-tips').innerHTML = `
      <div class="notice-box blue" style="margin-top:0">
        <strong>针对你当前方案的避坑提醒</strong>
        <ul style="margin:6px 0 0;padding-left:18px">
          ${res.tips.map((t) => `<li>${t}</li>`).join('')}
        </ul>
      </div>
      <div class="notice-box amber" style="margin-top:0">
        <strong>短期高强度出行参考：一日票 ¥24 / 三日票 ¥60</strong><br/>
        按当前单程 ¥${state.primaryNew} 计，一日内坐满 <b>${oneDayBreakEven} 趟</b>即回本；连续 3 日坐满 <b>${threeDayBreakEven} 趟</b>买三日票更划算。
      </div>
    `;
  }

  inPNew.addEventListener('input', () => {
    state.primaryNew = Number(inPNew.value);
    state.routeLabel = `手动试算（单程 ¥${state.primaryNew}）`;
    render();
  });

  inPTrips.addEventListener('input', () => {
    state.primaryTrips = Number(inPTrips.value);
    mountEl.querySelectorAll('.quick-pill').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.trips) === state.primaryTrips);
    });
    render();
  });

  mountEl.querySelectorAll('.quick-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.primaryTrips = Number(btn.dataset.trips);
      inPTrips.value = String(state.primaryTrips);
      mountEl.querySelectorAll('.quick-pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      render();
    });
  });

  chkSec.addEventListener('change', () => {
    state.useSecondary = chkSec.checked;
    secPanel.style.display = chkSec.checked ? 'block' : 'none';
    render();
  });
  inSNew.addEventListener('input', () => {
    state.secondaryNew = Math.max(3, Math.min(15, Number(inSNew.value) || 3));
    state.secondaryOld = Math.max(3, state.secondaryNew - 1);
    render();
  });
  inSTrips.addEventListener('input', () => {
    state.secondaryTrips = Math.max(1, Math.min(40, Number(inSTrips.value) || 1));
    render();
  });

  render();

  return {
    setRoute(oldFare, newFare, label) {
      state.primaryOld = oldFare;
      state.primaryNew = newFare;
      state.routeLabel = label;
      inPNew.value = String(Math.min(15, Math.max(3, newFare)));
      render();
    },
    getState: () => state,
  };
}
