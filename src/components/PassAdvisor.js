/**
 * 「手头余卡诊断 & 退卡止损」独立轻量弹窗面板
 * - 自动继承主界面当前选中方案的票价、早晚不同价、通勤规律（含自定义排班）与每日趟数
 * - 弹窗内只需填写：卡型、大都会余次、到期日、到期前请假/出差天数
 * - 固定从今天起算，透明对比「继续用到到期」与「到期前退卡止损」
 */
import {
  addDays,
  buildCycleCalendar,
  formatLocalDate,
  parseLocalDate,
} from '../core/calendarEngine.js';
import { PASS_PACKS, calcDiscountedTotal } from '../core/fareEngine.js';
import { planMultiCycle } from '../core/multiCycleEngine.js';
import { trackEvent } from '../core/tracker.js';

const PASS_ADVISOR_KEY = 'sh_metro_2026_pass_advisor';

const SCHED_NAMES = {
  standard: '双休',
  altSat: '大小周',
  singleOff: '做六休一',
  custom: '自定义排班',
};

function loadPassFields(defaultExpDate = '') {
  try {
    const raw = JSON.parse(localStorage.getItem(PASS_ADVISOR_KEY) || '{}') || {};
    return {
      tier: [35, 45, 60, 90].includes(Number(raw.tier)) ? Number(raw.tier) : 45,
      rem: Number.isFinite(raw.rem) && raw.rem >= 1 && raw.rem <= 90 ? Math.round(raw.rem) : 18,
      expDate: raw.expDate && /^\d{4}-\d{2}-\d{2}$/.test(raw.expDate) ? raw.expDate : defaultExpDate,
      leaveDays: Number.isFinite(raw.leaveDays) && raw.leaveDays >= 0 && raw.leaveDays <= 25 ? Math.round(raw.leaveDays) : 0,
    };
  } catch {
    return {
      tier: 45,
      rem: 18,
      expDate: defaultExpDate,
      leaveDays: 0,
    };
  }
}

function savePassFields(fields) {
  try {
    localStorage.setItem(PASS_ADVISOR_KEY, JSON.stringify(fields));
  } catch {}
}

function fmtShort(dateStr) {
  if (!dateStr) return '';
  return dateStr.slice(5).replace('-', '/');
}

export function createPassAdvisor(mountEl, { onClose } = {}) {
  const realToday = formatLocalDate(new Date());
  const todayStr = realToday < '2026-12-01' ? '2026-12-01' : realToday;
  const maxExp = addDays(todayStr, 30);
  const defaultExp = addDays(todayStr, 15);
  const fields = loadPassFields(defaultExp);
  if (!fields.expDate || fields.expDate < todayStr || fields.expDate > maxExp) {
    fields.expDate = defaultExp;
  }

  let commute = {
    primaryNew: 8,
    returnNew: 0,
    thirdNew: 0,
    scheduleMode: 'standard',
    customSched: null,
    perDayTrips: 2,
    priorMonthSpent: 0,
    transferMode: 'none',
    suburbanFare: 12,
    metroLeg2Fare: 0,
  };

  function buildInheritedLabel() {
    const schedLabel = SCHED_NAMES[commute.scheduleMode] || '双休';
    const extraLegs = [];
    if (commute.perDayTrips >= 2 && commute.returnNew > 0 && commute.returnNew !== commute.primaryNew) {
      extraLegs.push(`返程 ¥${commute.returnNew}`);
    }
    if (commute.perDayTrips === 3 && commute.thirdNew > 0 && commute.thirdNew !== commute.primaryNew) {
      extraLegs.push(`第3趟 ¥${commute.thirdNew}`);
    }
    const legText = extraLegs.length ? `（${extraLegs.join(' · ')}）` : '';
    const extraTags = [];
    if (commute.priorMonthSpent > 0) extraTags.push(`本月已刷 ¥${commute.priorMonthSpent}`);
    if (commute.transferMode === 'bus') extraTags.push('+公交');
    if (commute.transferMode === 'suburban') extraTags.push(`+市域 ¥${commute.suburbanFare}`);
    const tailText = extraTags.length ? ` · ${extraTags.join(' · ')}` : '';
    return `单程 ¥${commute.primaryNew}${legText} · ${schedLabel} · 每日 ${commute.perDayTrips} 趟${tailText}`;
  }

  function render() {
    savePassFields(fields);

    const pack = PASS_PACKS.find((p) => p.n === fields.tier) || PASS_PACKS[1];
    const diffDays = Math.max(0, Math.round((parseLocalDate(fields.expDate) - parseLocalDate(todayStr)) / 86400000));
    const windowDays = Math.min(35, diffDays + 1);

    const activeCustomSched = commute.scheduleMode === 'custom' && commute.customSched
      ? { ...commute.customSched, anchorDate: todayStr }
      : null;

    const baseDays = buildCycleCalendar({
      startDateStr: todayStr,
      windowDays,
      scheduleMode: commute.scheduleMode,
      customSched: activeCustomSched,
      holidayMode: commute.holidayMode || null,
    });
    const overrides = new Map();
    let leaveLeft = fields.leaveDays;
    for (const d of baseDays) {
      if (d.isCommute && leaveLeft > 0) {
        overrides.set(d.dateStr, false);
        leaveLeft--;
      }
    }

    const activeCommuteDays = baseDays.filter((d) =>
      overrides.has(d.dateStr) ? overrides.get(d.dateStr) : d.isCommute
    );

    const perDay = commute.perDayTrips || 2;
    const totalRemTrips = activeCommuteDays.length * perDay;
    const used = Math.min(fields.rem, totalRemTrips);
    const waste = Math.max(0, fields.rem - used);

    let usedOutStr = null;
    if (used >= fields.rem && fields.rem > 0) {
      let accTrips = 0;
      for (const d of activeCommuteDays) {
        accTrips += perDay;
        if (accTrips >= fields.rem) {
          usedOutStr = d.dateStr;
          break;
        }
      }
    }

    // 余下 used 趟若改刷码按自然月满 90 元 9 折要花多少钱
    const usedTripsByMonth = new Map();
    let leftToCover = used;
    for (const d of activeCommuteDays) {
      if (leftToCover <= 0) break;
      const take = Math.min(leftToCover, perDay);
      const arr = usedTripsByMonth.get(d.monthKey) || [];
      for (let k = 0; k < take; k++) {
        const legFare =
          k === 1 && commute.returnNew > 0
            ? commute.returnNew
            : k === 2 && commute.thirdNew > 0
              ? commute.thirdNew
              : commute.primaryNew;
        arr.push(legFare);
      }
      usedTripsByMonth.set(d.monthKey, arr);
      leftToCover -= take;
    }
    const curMonthKey = todayStr.slice(0, 7);
    let cashForUsed = 0;
    for (const [mKey, fares] of usedTripsByMonth.entries()) {
      let acc = mKey === curMonthKey ? Math.max(0, commute.priorMonthSpent || 0) : 0;
      for (const f of fares) {
        const metroPay = acc >= 90 ? f * 0.9 : f;
        acc += metroPay;
        const busSave = commute.transferMode === 'bus' ? 1 : 0;
        cashForUsed += Math.max(0, metroPay - busSave);
      }
    }
    cashForUsed = Math.round(cashForUsed * 10) / 10;

    // 退卡估值：买卡原价 - 已刷次数 × 单程标准原价
    const alreadyUsed = Math.max(0, pack.n - fields.rem);
    const legFares = [commute.primaryNew];
    if (commute.transferMode === 'suburban' && commute.metroLeg2Fare > 0) {
      legFares.push(commute.metroLeg2Fare);
    } else {
      if (perDay >= 2) legFares.push(commute.returnNew > 0 ? commute.returnNew : commute.primaryNew);
      if (perDay >= 3) legFares.push(commute.thirdNew > 0 ? commute.thirdNew : commute.primaryNew);
    }
    const avgStdFare = legFares.reduce((s, f) => s + f, 0) / legFares.length;
    const estAlreadyUsedCost = Math.round(alreadyUsed * avgStdFare * 10) / 10;
    const estRefund = Math.max(0, Math.round((pack.price - estAlreadyUsedCost) * 10) / 10);
    const refundNetSave = Math.round((estRefund - cashForUsed) * 10) / 10;

    let nextBuyDate = null;
    let nextBuyTier = null;
    try {
      const dpRes = planMultiCycle({
        startDateStr: todayStr,
        scheduleMode: commute.scheduleMode,
        customSched: activeCustomSched,
        cycles: 12,
        primaryNew: commute.primaryNew,
        returnNew: commute.returnNew,
        thirdNew: commute.thirdNew,
        perDayTrips: perDay,
        priorMonthSpent: commute.priorMonthSpent || 0,
        busFare: commute.transferMode === 'bus' ? 2 : 0,
        suburbanFare: commute.transferMode === 'suburban' ? commute.suburbanFare : 0,
        metroLeg2Fare: commute.transferMode === 'suburban' ? commute.metroLeg2Fare : 0,
        existingRem: fields.rem,
        existingExpDate: fields.expDate,
        existingTier: fields.tier,
        overrides,
      });
      if (dpRes?.buys?.length) {
        nextBuyDate = dpRes.buys[0].dateStr;
        nextBuyTier = dpRes.buys[0].n;
      }
    } catch {}

    const refundWorthIt = refundNetSave >= 1;
    const verdictClass = refundWorthIt ? 'is-refund' : 'is-keep';
    const verdictHeadline = refundWorthIt
      ? `✅ 建议到期前退卡！比继续硬扛多挽回约 ¥${refundNetSave}`
      : `✅ 继续刷更划算！`;
    const verdictSub = refundWorthIt
      ? `按单程标准价估算，现在退卡可退回约 ¥${estRefund}，余下 ${used} 趟改刷码仅花 ¥${cashForUsed}，净省 ¥${refundNetSave}。`
      : estRefund === 0
        ? used === 0
          ? `到期前已无通勤安排，且你已刷 ${alreadyUsed} 次（折合标准原价 ¥${estAlreadyUsedCost}，已超卡面价 ¥${pack.price}），退卡预计可退 ¥0。`
          : `你已刷 ${alreadyUsed} 次（折合标准原价 ¥${estAlreadyUsedCost}，已超卡面价 ¥${pack.price}），退卡预计可退 ¥0，继续把剩下 ${used} 次刷完最稳。`
        : refundNetSave >= 0
          ? `退卡预计可退 ¥${estRefund}，与余下 ${used} 趟刷码（¥${cashForUsed}）几乎打平（仅差 ¥${refundNetSave}），不如继续刷完还省 1 次退卡额度。`
          : `退卡预计仅可退 ¥${estRefund}，而余下 ${used} 趟刷码要花 ¥${cashForUsed}（退卡反而多花 ¥${Math.abs(refundNetSave)}），不如继续刷完还省 1 次退卡额度。`;

    mountEl.innerHTML = `
      <div class="pa-modal-wrap">
        <div class="pa-inherit-bar">
          <span>📋 已继承当前方案：<b>${buildInheritedLabel()}</b></span>
          <span class="pa-inherit-sub">从今天（${fmtShort(todayStr)}）起算</span>
        </div>

        <div class="pa-modal-inputs">
          <div class="pa-row">
            <span class="cp-label">当前卡型</span>
            <div class="quick-fare-group" id="pa-tier-chips">
              ${PASS_PACKS.map(
                (p) => `<button type="button" class="quick-fare-chip ${p.n === fields.tier ? 'active' : ''}" data-patier="${p.n}">${p.n}次 ¥${p.price}</button>`
              ).join('')}
            </div>
          </div>

          <div class="pa-row pa-row-split">
            <div class="pa-field">
              <span class="cp-label">大都会余次</span>
              <button type="button" class="icon-btn" id="pa-rem-minus">−</button>
              <input type="number" id="pa-rem-input" min="1" max="90" value="${fields.rem}" class="cp-num-in cp-num-sm" />
              <button type="button" class="icon-btn" id="pa-rem-plus">+</button>
              <span style="font-size:12px;color:#475569">次</span>
            </div>
            <div class="pa-field">
              <label class="cp-label" for="pa-exp-input">到期日</label>
              <input type="date" id="pa-exp-input" min="${todayStr}" max="${maxExp}" value="${fields.expDate}" class="cp-date-sm" />
            </div>
            <div class="pa-field">
              <span class="cp-label">请假/出差</span>
              <button type="button" class="icon-btn" id="pa-leave-minus">−</button>
              <span id="pa-leave-val" class="cp-leave-val">${fields.leaveDays} 天</span>
              <button type="button" class="icon-btn" id="pa-leave-plus">+</button>
            </div>
          </div>
        </div>

        <div class="pa-card">
          <div class="pa-card-head">
            <span>🛟 退卡划算，还是继续用划算？</span>
            <span class="pa-pill ${refundWorthIt ? 'warn' : 'ok'}">${refundWorthIt ? '建议退卡止损' : '建议继续刷'}</span>
          </div>

          <div class="pa-compare-grid">
            <div class="pa-cmp-col ${!refundWorthIt ? 'is-win' : ''}">
              <div class="pa-cmp-title">方案 A：继续用到到期</div>
              <div class="pa-cmp-val">新增支出 <b>¥0</b></div>
              <div class="pa-cmp-desc">还能刷 <b>${used}</b> 次 · 到期作废 <b>${waste}</b> 次</div>
            </div>
            <div class="pa-cmp-col ${refundWorthIt ? 'is-win' : ''}">
              <div class="pa-cmp-title">方案 B：现在申请退卡</div>
              <div class="pa-cmp-val">净花 <b>¥${Math.round((cashForUsed - estRefund) * 10) / 10}</b></div>
              <div class="pa-cmp-desc">退回约 <b>¥${estRefund}</b> · ${used} 趟刷码花 <b>¥${cashForUsed}</b></div>
            </div>
          </div>

          <div class="pa-verdict ${verdictClass}">
            <div class="pa-verdict-title">${verdictHeadline}</div>
            <div class="pa-verdict-sub">${verdictSub}</div>
          </div>
          <div class="pa-rule-note">
            官方口径：有效期内在原购票渠道申请，按已乘行程【标准单程原价】扣费（每自然年最多退 3 次，过期不可退）。若此前曾用次卡刷过短途（低于当前单程价），实际可退金额会略高于此估值。
          </div>
        </div>

        <div class="pa-card">
          <div class="pa-card-head">
            <span>🚇 短途怎么刷 &amp; 下张卡无缝接力</span>
            <span class="pa-pill ${waste > 0 ? 'warn' : 'ok'}">${waste > 0 ? `余 ${waste} 次会作废` : '零作废'}</span>
          </div>
          <div class="pa-relay-body">
            ${
              waste > 0
                ? `<p>按当前方案，${fmtShort(fields.expDate)} 到期前预计刷 <b>${used} 次</b>，还剩 <b>${waste} 次</b>用不完。若不退卡，近期周末/短途出行<b>统统优先刷次卡</b>。</p>`
                : `<p>按当前方案，余下的 <b>${fields.rem} 次</b>预计在 <b>${usedOutStr ? fmtShort(usedOutStr) : fmtShort(fields.expDate)}</b> 刷完（零作废），¥3–4 短途建议直接刷码。</p>`
            }
            ${
              nextBuyDate
                ? `<div class="pa-next-box">
                     <span>🔄 <b>无缝接力建议</b>：用完后，下张建议 <b>${fmtShort(nextBuyDate)}</b> 开 <b>${nextBuyTier} 次卡</b></span>
                     <button type="button" class="pa-jump-btn" id="pa-done-close">知道了 ✓</button>
                   </div>`
                : ''
            }
          </div>
        </div>
      </div>
    `;

    mountEl.querySelectorAll('#pa-tier-chips .quick-fare-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        fields.tier = Number(btn.dataset.patier);
        if (fields.rem > fields.tier) fields.rem = fields.tier;
        trackEvent('pa_tier', `${fields.tier}`);
        render();
      });
    });

    const setRem = (val) => {
      const n = Math.min(fields.tier, Math.max(1, Math.round(Number(val) || 1)));
      if (fields.rem !== n) {
        fields.rem = n;
        render();
      }
    };
    mountEl.querySelector('#pa-rem-minus')?.addEventListener('click', () => {
      if (fields.rem > 1) setRem(fields.rem - 1);
    });
    mountEl.querySelector('#pa-rem-plus')?.addEventListener('click', () => {
      if (fields.rem < fields.tier) setRem(fields.rem + 1);
    });
    const remInput = mountEl.querySelector('#pa-rem-input');
    let remTimer = null;
    remInput?.addEventListener('input', () => {
      clearTimeout(remTimer);
      remTimer = setTimeout(() => {
        const n = Number(remInput.value);
        if (Number.isFinite(n) && n >= 1 && n <= 90) setRem(n);
      }, 220);
    });
    remInput?.addEventListener('change', () => {
      clearTimeout(remTimer);
      setRem(remInput.value);
    });

    mountEl.querySelector('#pa-exp-input')?.addEventListener('change', (e) => {
      if (e.target.value) {
        const v = e.target.value;
        fields.expDate = v < todayStr ? todayStr : v > maxExp ? maxExp : v;
        render();
      }
    });

    mountEl.querySelector('#pa-leave-minus')?.addEventListener('click', () => {
      if (fields.leaveDays > 0) {
        fields.leaveDays--;
        trackEvent('pa_leave', `${fields.leaveDays}`);
        render();
      }
    });
    mountEl.querySelector('#pa-leave-plus')?.addEventListener('click', () => {
      if (fields.leaveDays < 25) {
        fields.leaveDays++;
        trackEvent('pa_leave', `${fields.leaveDays}`);
        render();
      }
    });

    mountEl.querySelector('#pa-done-close')?.addEventListener('click', () => {
      onClose?.();
    });
  }

  return {
    openWithCommute(cycleState) {
      if (cycleState) {
        commute = {
          primaryNew: cycleState.primaryNew ?? 8,
          returnNew: cycleState.returnNew ?? 0,
          thirdNew: cycleState.thirdNew ?? 0,
          scheduleMode: cycleState.scheduleMode || 'standard',
          customSched: cycleState.customSched ? { ...cycleState.customSched } : null,
          perDayTrips: [1, 2, 3].includes(cycleState.perDayTrips) ? cycleState.perDayTrips : 2,
          priorMonthSpent: Math.max(0, Number(cycleState.priorMonthSpent) || 0),
          transferMode: cycleState.transferMode || 'none',
          suburbanFare: Number(cycleState.suburbanFare) || 12,
          metroLeg2Fare: Number(cycleState.metroLeg2Fare) || 0,
        };
      }
      render();
    },
  };
}
