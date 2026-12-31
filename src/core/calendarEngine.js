/**
 * 2026.12 - 2027.12 上海地铁日历周期与节假日购票优化引擎
 * - 内置 2027 年国务院官方节假日及调休上班安排
 * - 严格按本地 YYYY-MM-DD 运算，杜绝 UTC 时区偏差
 * - 支持 30 天（保守）与 31 天（激活当日+之后30日）双口径
 * - 支持跨自然月满 90 元清零分段精确模拟、错峰开卡避假推荐、全年 13 个月总览
 */
import { PASS_PACKS, calcDiscountedTotal } from './fareEngine.js';

// 2026 年国务院官方放假日期 -> 假日名称
export const HOLIDAYS_2026 = {
  // 元旦 1.1 - 1.3
  '2026-01-01': '元旦',
  '2026-01-02': '元旦',
  '2026-01-03': '元旦',
  // 春节 2.15 - 2.23 (9天)
  '2026-02-15': '春节',
  '2026-02-16': '春节',
  '2026-02-17': '春节',
  '2026-02-18': '春节',
  '2026-02-19': '春节',
  '2026-02-20': '春节',
  '2026-02-21': '春节',
  '2026-02-22': '春节',
  '2026-02-23': '春节',
  // 清明 4.4 - 4.6
  '2026-04-04': '清明',
  '2026-04-05': '清明',
  '2026-04-06': '清明',
  // 五一 5.1 - 5.5
  '2026-05-01': '五一',
  '2026-05-02': '五一',
  '2026-05-03': '五一',
  '2026-05-04': '五一',
  '2026-05-05': '五一',
  // 端午 6.19 - 6.21
  '2026-06-19': '端午',
  '2026-06-20': '端午',
  '2026-06-21': '端午',
  // 中秋 9.25 - 9.27
  '2026-09-25': '中秋',
  '2026-09-26': '中秋',
  '2026-09-27': '中秋',
  // 国庆 10.1 - 10.7
  '2026-10-01': '国庆',
  '2026-10-02': '国庆',
  '2026-10-03': '国庆',
  '2026-10-04': '国庆',
  '2026-10-05': '国庆',
  '2026-10-06': '国庆',
  '2026-10-07': '国庆',
};

// 2026 年法定调休上班日
export const ADJUST_WORKDAYS_2026 = {
  '2026-01-04': '元旦调班',
  '2026-02-14': '春节调班',
  '2026-02-28': '春节调班',
  '2026-05-09': '五一调班',
  '2026-09-20': '国庆调班',
  '2026-10-10': '国庆调班',
};

// 2027 年国务院官方放假日期 -> 假日名称
export const HOLIDAYS_2027 = {
  // 元旦 1.1 - 1.3
  '2027-01-01': '元旦',
  '2027-01-02': '元旦',
  '2027-01-03': '元旦',
  // 春节 2.5 - 2.13 (9天)
  '2027-02-05': '春节',
  '2027-02-06': '春节',
  '2027-02-07': '春节',
  '2027-02-08': '春节',
  '2027-02-09': '春节',
  '2027-02-10': '春节',
  '2027-02-11': '春节',
  '2027-02-12': '春节',
  '2027-02-13': '春节',
  // 清明 4.3 - 4.5
  '2027-04-03': '清明',
  '2027-04-04': '清明',
  '2027-04-05': '清明',
  // 五一 5.1 - 5.5 (5天)
  '2027-05-01': '五一',
  '2027-05-02': '五一',
  '2027-05-03': '五一',
  '2027-05-04': '五一',
  '2027-05-05': '五一',
  // 端午 6.9
  '2027-06-09': '端午',
  // 中秋 9.15
  '2027-09-15': '中秋',
  // 国庆 10.1 - 10.7 (7天)
  '2027-10-01': '国庆',
  '2027-10-02': '国庆',
  '2027-10-03': '国庆',
  '2027-10-04': '国庆',
  '2027-10-05': '国庆',
  '2027-10-06': '国庆',
  '2027-10-07': '国庆',
};

// 2027 年法定调休上班日
export const ADJUST_WORKDAYS_2027 = {
  '2027-01-31': '春节调班',
  '2027-02-14': '春节调班',
  '2027-05-08': '五一调班',
  '2027-09-26': '国庆调班',
  '2027-10-09': '国庆调班',
};

/**
 * 合并后台下发的节假日/调休热更新配置
 */
export function mergeRuntimeCalendarOverrides({ extraHolidays = {}, extraAdjustWorkdays = {} } = {}) {
  if (extraHolidays && typeof extraHolidays === 'object') {
    for (const [k, v] of Object.entries(extraHolidays)) {
      if (String(k).startsWith('2026-')) HOLIDAYS_2026[k] = v;
      else HOLIDAYS_2027[k] = v;
    }
  }
  if (extraAdjustWorkdays && typeof extraAdjustWorkdays === 'object') {
    for (const [k, v] of Object.entries(extraAdjustWorkdays)) {
      if (String(k).startsWith('2026-')) ADJUST_WORKDAYS_2026[k] = v;
      else ADJUST_WORKDAYS_2027[k] = v;
    }
  }
}

/**
 * 动态计算日期快捷按钮（今天/12.01首日 + 下周一 + 未来最近 3 个节假日档期）
 */
export function getQuickDateShortcuts(now = new Date()) {
  const todayStr = formatLocalDate(now);
  const clampedToday = todayStr < '2026-12-01' ? '2026-12-01' : todayStr > '2027-12-31' ? '2027-12-31' : todayStr;
  const shortcuts = [
    todayStr < '2026-12-01'
      ? { label: '12.01首日', date: '2026-12-01' }
      : { label: '今天', date: clampedToday },
  ];

  // 计算下周一
  const wd = getWeekday(clampedToday);
  const daysToNextMon = wd === 1 ? 7 : (8 - wd) % 7;
  const nextMon = addDays(clampedToday, daysToNextMon);
  if (nextMon <= '2027-12-31') {
    shortcuts.push({ label: '下周一', date: nextMon });
  }

  // 未来尚未结束的 3 个节假日档期
  const HOLIDAY_WINDOWS = [
    { label: '元旦档', date: '2026-12-20', holidayEnd: '2027-01-03' },
    { label: '春节档', date: '2027-01-20', holidayEnd: '2027-02-13' },
    { label: '清明档', date: '2027-03-20', holidayEnd: '2027-04-05' },
    { label: '五一档', date: '2027-04-15', holidayEnd: '2027-05-05' },
    { label: '国庆档', date: '2027-09-20', holidayEnd: '2027-10-07' },
  ];
  const upcoming = HOLIDAY_WINDOWS.filter((w) => w.holidayEnd >= todayStr).slice(0, 3);
  for (const w of upcoming) {
    shortcuts.push({ label: w.label, date: w.date });
  }
  return shortcuts;
}

export function parseLocalDate(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function formatLocalDate(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr, offset) {
  const dt = parseLocalDate(dateStr);
  dt.setDate(dt.getDate() + offset);
  return formatLocalDate(dt);
}

export function getWeekday(dateStr) {
  return parseLocalDate(dateStr).getDay(); // 0=日, 1..5=一..五, 6=六
}

export function isIsoWeekSatAlt(dateStr) {
  // 大小周：以 2026-12-05 周六为参考双周起算，隔周周六上班
  const ref = parseLocalDate('2026-12-05');
  const cur = parseLocalDate(dateStr);
  const diffDays = Math.round((cur - ref) / 86400000);
  const weeks = Math.floor(diffDays / 7);
  return weeks % 2 === 0;
}

export const HOLIDAY_MODES = ['full', 'noAdjust', 'none'];

export function resolveHolidayMode(scheduleMode = 'standard', customSched = null, holidayMode = null) {
  if (HOLIDAY_MODES.includes(holidayMode)) return holidayMode;
  if (scheduleMode === 'custom' && customSched && customSched.skipHolidays === false) {
    return 'none';
  }
  return 'full';
}

export function classifyDay(dateStr, scheduleMode = 'standard', customSched = null, holidayMode = null) {
  const wd = getWeekday(dateStr);
  const holidayName = HOLIDAYS_2026[dateStr] || HOLIDAYS_2027[dateStr] || '';
  const adjustName = ADJUST_WORKDAYS_2026[dateStr] || ADJUST_WORKDAYS_2027[dateStr] || '';
  const mode = resolveHolidayMode(scheduleMode, customSched, holidayMode);

  if (scheduleMode === 'custom' && customSched) {
    if (mode !== 'none' && holidayName) {
      return { dayType: 'holiday', holidayName, defaultCommute: false };
    }
    if (customSched.kind === 'rotation') {
      const workD = Math.max(1, Number(customSched.workDays) || 1);
      const restD = Math.max(1, Number(customSched.restDays) || 1);
      const cycle = workD + restD;
      const anchor = parseLocalDate(customSched.anchorDate || dateStr);
      const diff = Math.round((parseLocalDate(dateStr) - anchor) / 86400000);
      const pos = ((diff % cycle) + cycle) % cycle;
      const isWork = pos < workD;
      return { dayType: isWork ? 'work' : 'weekend', holidayName: isWork ? '轮班' : '', defaultCommute: isWork };
    }
    if (mode === 'full' && adjustName) {
      return { dayType: 'adjust', holidayName: adjustName, defaultCommute: true };
    }
    const wds = Array.isArray(customSched.weekdays) ? customSched.weekdays : [1, 3, 5];
    const isWork = wds.includes(wd);
    return { dayType: isWork ? 'work' : 'weekend', holidayName: '', defaultCommute: isWork };
  }

  if (mode !== 'none' && holidayName) {
    return { dayType: 'holiday', holidayName, defaultCommute: false };
  }
  if (mode === 'full' && adjustName) {
    return {
      dayType: 'adjust',
      holidayName: adjustName,
      defaultCommute: scheduleMode !== 'hybrid3',
    };
  }
  if (wd === 0 || wd === 6) {
    if (scheduleMode === 'singleOff' && wd === 6) {
      return { dayType: 'work', holidayName: '单休班', defaultCommute: true };
    }
    if (scheduleMode === 'altSat' && wd === 6 && isIsoWeekSatAlt(dateStr)) {
      return { dayType: 'work', holidayName: '大小周班', defaultCommute: true };
    }
    return { dayType: 'weekend', holidayName: '', defaultCommute: false };
  }
  // 周一至周五
  if (scheduleMode === 'hybrid3') {
    // 每周去公司 3 天：周一(1)、周三(3)、周五(5)
    return { dayType: 'work', holidayName: '', defaultCommute: wd === 1 || wd === 3 || wd === 5 };
  }
  return { dayType: 'work', holidayName: '', defaultCommute: true };
}

/**
 * 构建 31 天周期日历数组（激活当日 + 之后 30 个完整自然日）
 */
export function buildCycleCalendar({
  startDateStr,
  windowDays = 31,
  scheduleMode = 'standard',
  customSched = null,
  holidayMode = null,
  customOverrides = null,
}) {
  const days = [];
  for (let i = 0; i < windowDays; i++) {
    const dateStr = addDays(startDateStr, i);
    const dt = parseLocalDate(dateStr);
    const wd = dt.getDay();
    const cls = classifyDay(dateStr, scheduleMode, customSched, holidayMode);
    const hasOverride = customOverrides && customOverrides.has(dateStr);
    const isCommute = hasOverride ? Boolean(customOverrides.get(dateStr)) : cls.defaultCommute;

    days.push({
      index: i,
      dateStr,
      monthKey: dateStr.slice(0, 7),
      monthNum: dt.getMonth() + 1,
      dayOfMonth: dt.getDate(),
      weekday: wd,
      dayType: cls.dayType,
      holidayName: cls.holidayName,
      defaultCommute: cls.defaultCommute,
      isCommute,
      overridden: hasOverride,
    });
  }
  return days;
}

/**
 * 跨自然月精确模拟周期购票账本
 */
export function evaluateCycle({
  days,
  primaryOld,
  primaryNew,
  returnOld = 0,
  returnNew = 0,
  perDayTrips = 2,
  thirdNew = 0,
  extraTrips = 0,
  extraOld = 3,
  extraNew = 4,
  priorMonthSpent = 0,
}) {
  // 返程票价与去程不同时（如早 ¥4 晚 ¥6）；0 表示与去程相同
  const retNew = returnNew > 0 ? returnNew : primaryNew;
  const retOld = returnNew > 0 ? returnOld || primaryOld : primaryOld;
  const tripsPerDay = Math.max(1, Math.min(3, Number(perDayTrips) || 2));
  const t3New = tripsPerDay >= 3 ? (thirdNew > 0 ? thirdNew : primaryNew) : 0;
  const commuteDays = days.filter((d) => d.isCommute);
  const commuteTrips = commuteDays.length * tripsPerDay;
  const totalTrips = commuteTrips + extraTrips;

  // 按自然月分组计算满额优惠（跨月清零）
  const monthGroups = new Map();
  const ensureMonthGroup = (mk) => {
    if (!monthGroups.has(mk)) {
      monthGroups.set(mk, { monthKey: mk, newFares: [], oldFares: [] });
    }
    return monthGroups.get(mk);
  };
  for (const d of commuteDays) {
    const g = ensureMonthGroup(d.monthKey);
    g.newFares.push(primaryNew);
    g.oldFares.push(primaryOld);
    if (tripsPerDay >= 2) {
      g.newFares.push(retNew);
      g.oldFares.push(retOld);
    }
    if (tripsPerDay >= 3) {
      g.newFares.push(t3New);
      g.oldFares.push(primaryOld);
    }
  }

  // 额外出行：与滚动 DP 口径一致，按本周期（起算日+30天）内非通勤日从前到后依次摊入，跨月自然归入对应月份
  if (extraTrips > 0 && days.length > 0) {
    const offDays = days.filter((d) => !d.isCommute);
    let left = extraTrips;
    const pushExtraDay = (d) => {
      const g = ensureMonthGroup(d.monthKey);
      g.newFares.push(extraNew);
      g.oldFares.push(extraOld);
      left--;
    };
    for (let r = 0; r < 5 && left > 0 && offDays.length; r++) {
      for (const d of offDays) {
        if (left === 0) break;
        pushExtraDay(d);
      }
    }
    while (left > 0) {
      for (const d of days) {
        if (left === 0) break;
        pushExtraDay(d);
      }
    }
  }

  let newPayAsYouGo = 0;
  let oldActual = 0;
  let newFull = 0;
  const monthBreakdown = [];

  const firstMonthKey = days[0]?.monthKey || '';
  const sortedKeys = [...monthGroups.keys()].sort();
  sortedKeys.forEach((mk) => {
    const g = monthGroups.get(mk);
    const fullM = g.newFares.reduce((s, x) => s + x, 0);
    newFull += fullM;

    // 首月叠加 priorMonthSpent 后计算满 90 打 9 折
    const initNew = mk === firstMonthKey ? priorMonthSpent : 0;
    let accN = initNew;
    let spentN = 0;
    for (const f of g.newFares) {
      const pay = accN >= 90 ? f * 0.9 : f;
      spentN += pay;
      accN += pay;
    }
    spentN = Math.round(spentN * 100) / 100;
    newPayAsYouGo += spentN;

    const spentO = calcDiscountedTotal(g.oldFares, 70);
    oldActual += spentO;

    monthBreakdown.push({
      monthKey: mk,
      trips: g.newFares.length,
      full: fullM,
      payg: spentN,
      priorApplied: initNew,
    });
  });

  newPayAsYouGo = Math.round(newPayAsYouGo * 100) / 100;
  oldActual = Math.round(oldActual * 100) / 100;

  // 构建按时间顺序排列的行程列表（用于次卡优先抵扣高价行程后，剩余散票按真实月份与顺序累计满90打9折）
  const extraByDay = new Map();
  if (extraTrips > 0 && days.length > 0) {
    const offDays = days.filter((d) => !d.isCommute);
    let left = extraTrips;
    const addExtra = (d) => {
      extraByDay.set(d.dateStr, (extraByDay.get(d.dateStr) || 0) + 1);
      left--;
    };
    for (let r = 0; r < 5 && left > 0 && offDays.length; r++) {
      for (const d of offDays) {
        if (left === 0) break;
        addExtra(d);
      }
    }
    while (left > 0) {
      for (const d of days) {
        if (left === 0) break;
        addExtra(d);
      }
    }
  }

  const allTrips = [];
  for (const d of days) {
    if (d.isCommute) {
      allTrips.push({ idx: allTrips.length, monthKey: d.monthKey, fare: primaryNew });
      if (tripsPerDay >= 2) allTrips.push({ idx: allTrips.length, monthKey: d.monthKey, fare: retNew });
      if (tripsPerDay >= 3) allTrips.push({ idx: allTrips.length, monthKey: d.monthKey, fare: t3New });
    }
    const exCnt = extraByDay.get(d.dateStr) || 0;
    for (let j = 0; j < exCnt; j++) {
      allTrips.push({ idx: allTrips.length, monthKey: d.monthKey, fare: extraNew });
    }
  }

  const calcExtraCashCost = (cardCap) => {
    if (allTrips.length <= cardCap) return 0;
    // 次卡优先抵扣高价行程（同价按时间先后覆盖），剩余散票按真实时间顺序分自然月累计实付满90打9折
    const sortedForCard = [...allTrips].sort((a, b) => (b.fare !== a.fare ? b.fare - a.fare : a.idx - b.idx));
    const covered = new Set(sortedForCard.slice(0, cardCap).map((t) => t.idx));
    const cashTrips = allTrips.filter((t) => !covered.has(t.idx));

    let curMonth = null;
    let acc = 0;
    let total = 0;
    for (const t of cashTrips) {
      if (t.monthKey !== curMonth) {
        curMonth = t.monthKey;
        acc = curMonth === firstMonthKey ? priorMonthSpent : 0;
      }
      const pay = acc >= 90 ? t.fare * 0.9 : t.fare;
      total += pay;
      acc += pay;
    }
    return Math.round(total * 100) / 100;
  };

  const plans = [
    {
      id: 'payg',
      name: '直接刷码/刷卡（满90享9折）',
      shortName: '满 90 打 9 折',
      cost: newPayAsYouGo,
      kind: 'payg',
      detail:
        monthBreakdown.length > 1
          ? `跨 ${monthBreakdown.length} 个自然月清零：${monthBreakdown
              .map((m) => `${Number(m.monthKey.slice(5))}月¥${m.payg}`)
              .join(' + ')}`
          : newFull >= 90
          ? `原价 ¥${newFull}，累计满 ¥90 后后续 9 折`
          : `未满 ¥90 门槛，按原价 ¥${newFull}`,
    },
  ];

  for (const pack of PASS_PACKS) {
    const extraCount = Math.max(0, totalTrips - pack.n);
    const extraCost = calcExtraCashCost(pack.n);
    const totalCost = Math.round((pack.price + extraCost) * 100) / 100;
    const isPure = totalTrips <= pack.n;
    const wasted = isPure ? pack.n - totalTrips : 0;

    plans.push({
      id: `pack_${pack.n}`,
      name: isPure ? pack.label : `${pack.label} + ${extraCount} 次散票`,
      shortName: isPure ? `${pack.n} 次计次票` : `${pack.n}次票+散票`,
      cost: totalCost,
      packN: pack.n,
      packPrice: pack.price,
      wasted,
      kind: isPure ? 'pack' : 'hybrid',
      detail: isPure
        ? `折合 ¥${(pack.price / Math.max(1, totalTrips)).toFixed(2)}/次（${
            wasted > 0 ? `余 ${wasted} 次` : '刚好用完'
          }）`
        : `${pack.label} ¥${pack.price} 抵扣高价行程 + ${extraCount} 次散票 ¥${extraCost}`,
    });
  }

  if (totalTrips > 45) {
    const bestSingleCost = Math.min(...plans.map((p) => p.cost));
    const combos = [
      [PASS_PACKS[0], PASS_PACKS[0]],
      [PASS_PACKS[1], PASS_PACKS[0]],
      [PASS_PACKS[1], PASS_PACKS[1]],
      [PASS_PACKS[2], PASS_PACKS[1]],
      [PASS_PACKS[2], PASS_PACKS[2]],
      [PASS_PACKS[3], PASS_PACKS[0]],
      [PASS_PACKS[3], PASS_PACKS[1]],
    ];
    for (const [p1, p2] of combos) {
      const cap = p1.n + p2.n;
      if (cap > totalTrips * 1.25) continue;
      const extraCount = Math.max(0, totalTrips - cap);
      const extraCost = calcExtraCashCost(cap);
      const totalCost = Math.round((p1.price + p2.price + extraCost) * 100) / 100;
      if (totalCost > bestSingleCost + 25) continue;
      plans.push({
        id: `combo_${p1.n}_${p2.n}`,
        name:
          extraCount === 0
            ? `${p1.n}次 + ${p2.n}次计次票（用完续购）`
            : `${p1.n}次 + ${p2.n}次 + ${extraCount}次散票`,
        shortName: `${p1.n}+${p2.n}次续购`,
        cost: totalCost,
        kind: 'combo',
        detail: `两张计次票共 ${cap} 次（¥${p1.price + p2.price}）${
          extraCount ? ` + 散票 ¥${extraCost}` : ''
        }`,
      });
    }
  }

  const sortedPlans = [...plans].sort((a, b) => {
    if (Math.abs(a.cost - b.cost) > 0.01) return a.cost - b.cost;
    return a.id === 'payg' ? -1 : 1;
  });

  const best = sortedPlans[0];
  const saveVsPayg = Math.round((newPayAsYouGo - best.cost) * 100) / 100;
  const deltaVsOldActual = Math.round((best.cost - oldActual) * 100) / 100;

  // 统计周期内的节假日
  const holidaysInCycle = [...new Set(days.filter((d) => d.dayType === 'holiday' && d.holidayName).map((d) => d.holidayName))];
  const holidayDaysCount = days.filter((d) => d.dayType === 'holiday').length;

  return {
    commuteDaysCount: commuteDays.length,
    commuteTrips,
    totalTrips,
    newFull,
    newPayAsYouGo,
    oldActual,
    monthBreakdown,
    sortedPlans,
    best,
    saveVsPayg,
    deltaVsOldActual,
    holidaysInCycle,
    holidayDaysCount,
    startDate: days[0]?.dateStr || '',
    endDate: days[days.length - 1]?.dateStr || '',
  };
}

/**
 * 错峰开卡避假推荐算法：
 * 向后扫描 1~16 天内的候选激活日（必须是通勤日），比较能覆盖多少个通勤日
 */
export function findOptimalStartDate({
  startDateStr,
  windowDays = 31,
  scheduleMode = 'standard',
  customSched = null,
  holidayMode = null,
  primaryOld,
  primaryNew,
  returnOld = 0,
  returnNew = 0,
  perDayTrips = 2,
  thirdNew = 0,
}) {
  const baseDays = buildCycleCalendar({ startDateStr, windowDays, scheduleMode, customSched, holidayMode });
  const baseEval = evaluateCycle({ days: baseDays, primaryOld, primaryNew, returnOld, returnNew, perDayTrips, thirdNew });
  const baseWorkDays = baseEval.commuteDaysCount;

  let bestCand = null;
  for (let shift = 1; shift <= 26; shift++) {
    const candStart = addDays(startDateStr, shift);
    const cls = classifyDay(candStart, scheduleMode, customSched, holidayMode);
    if (!cls.defaultCommute) continue; // 只建议在通勤日激活

    const candDays = buildCycleCalendar({ startDateStr: candStart, windowDays, scheduleMode, customSched, holidayMode });
    const candEval = evaluateCycle({ days: candDays, primaryOld, primaryNew, returnOld, returnNew, perDayTrips, thirdNew });
    const gain = candEval.commuteDaysCount - baseWorkDays;

    if (gain >= 2) {
      if (!bestCand || candEval.commuteDaysCount > bestCand.workDays) {
        // 统计从原起点到 candStart 前一天的过渡通勤日
        let preGapWorkDays = 0;
        for (let j = 0; j < shift; j++) {
          if (classifyDay(addDays(startDateStr, j), scheduleMode, customSched, holidayMode).defaultCommute) {
            preGapWorkDays++;
          }
        }
        bestCand = {
          candStart,
          shift,
          workDays: candEval.commuteDaysCount,
          gain,
          preGapWorkDays,
          candBestPlan: candEval.best,
          holidaysSkipped: baseEval.holidaysInCycle,
        };
      }
    }
  }

  return bestCand;
}

/**
 * 构建 2026-12 ~ 2027-12 全年 13 个月购票全景
 */
export function buildYearOverview({
  primaryOld,
  primaryNew,
  returnOld = 0,
  returnNew = 0,
  perDayTrips = 2,
  thirdNew = 0,
  scheduleMode = 'standard',
  customSched = null,
  holidayMode = null,
  windowDays = 31,
}) {
  const months = [
    '2026-12',
    '2027-01', '2027-02', '2027-03', '2027-04',
    '2027-05', '2027-06', '2027-07', '2027-08',
    '2027-09', '2027-10', '2027-11', '2027-12',
  ];

  return months.map((ym) => {
    const [y, m] = ym.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    let firstWorkday = `${ym}-01`;
    let monthWorkDays = 0;
    const hols = new Set();
    let foundFirst = false;

    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${ym}-${String(d).padStart(2, '0')}`;
      const cls = classifyDay(ds, scheduleMode, customSched, holidayMode);
      if (cls.holidayName && cls.dayType === 'holiday') hols.add(cls.holidayName);
      if (cls.defaultCommute) {
        monthWorkDays++;
        if (!foundFirst) {
          firstWorkday = ds;
          foundFirst = true;
        }
      }
    }

    const cycleDays = buildCycleCalendar({ startDateStr: firstWorkday, windowDays, scheduleMode, customSched, holidayMode });
    const res = evaluateCycle({ days: cycleDays, primaryOld, primaryNew, returnOld, returnNew, perDayTrips, thirdNew });

    return {
      ym,
      label: ym === '2026-12' ? '26年12月' : `${m}月`,
      firstWorkday,
      monthWorkDays,
      cycleWorkDays: res.commuteDaysCount,
      holidays: [...hols],
      best: res.best,
      saveVsPayg: res.saveVsPayg,
    };
  });
}
