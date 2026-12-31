/**
 * 跨周期购票排程（连续通勤 / 跨月跨年）
 *
 * 为什么需要它：
 *   现有的 evaluateCycle 只模拟「一个 31 天周期」，周期末端没用完的次数一律按作废处理。
 *   但计次票的真实规则是「开通当日 + 30 个自然日有效」，也就是说：
 *     - 12/01 开的卡 12/31 到期，确实用不到 1 月；
 *     - 12/30 开的卡能一直用到 1/29，元旦后照样能刷。
 *   所以「本周期买什么最省」和「我下个月还继续坐，怎么买最省」是两个问题。
 *   这里用滚动 DP 回答第二个：一张卡一个有保质期的库存，任意一天都能决定刷码 / 刷卡 / 现买一张新卡。
 *
 * 约束（与官方口径一致）：
 *   1. 同一时间只能有一张在途计次票 → 必须等上一张用完才能买下一张；
 *   2. 计次票有效期 = 开通日 + 30 天（含开通当日，共 31 个自然日）；
 *   3. 满 90 元打 9 折按自然月累计，跨月清零，且只统计刷码的实付金额（次卡不参与累计）。
 */
import { PASS_PACKS } from './fareEngine.js';
import { addDays, classifyDay, evaluateCycle, parseLocalDate } from './calendarEngine.js';

const MONTHLY_THRESHOLD = 9000; // 90 元，单位分
const CARD_VALID_DAYS = 30;

/** 票价（分）+ 当月累计（分）→ 本趟实付（分） */
function payCash(cents, acc) {
  return acc >= MONTHLY_THRESHOLD ? Math.round(cents * 0.9) : cents;
}

/**
 * 计算单趟「刷码/交通卡」实际支出（分）
 * - 公交 → 地铁 (t.busFirst === true)：公交付原价；地铁先减 ¥1，减后实付计入满 90 累计，满 90 后再打 9 折（先减后折）
 * - 地铁 → 公交 (t.busFirst === false)：地铁原价计入满 90 累计，满 90 后打 9 折；公交享换乘立减 ¥1
 * - 无公交 (t.busCents === 0)：仅算地铁/市域
 */
function calcCashTrip(t, accCents) {
  const hasBus = t.busCents > 0;
  if (hasBus && t.busFirst) {
    const metroBase = Math.max(0, t.cents - 100);
    const metroPay = payCash(metroBase, accCents);
    return {
      metroPay,
      busPay: t.busCents,
      nextAcc: Math.min(MONTHLY_THRESHOLD, accCents + metroPay),
    };
  }
  const metroPay = payCash(t.cents, accCents);
  const busPay = hasBus ? Math.max(0, t.busCents - 100) : 0;
  return {
    metroPay,
    busPay,
    nextAcc: Math.min(MONTHLY_THRESHOLD, accCents + metroPay),
  };
}

/**
 * 构造连续多周期的行程序列
 * - 通勤日：每天 perDayTrips 趟，按 primaryNew 计
 * - 额外出行：每个周期 extraTrips 趟，按 extraNew 计，摊到该周期的非通勤日
 */
function buildTrips({
  startDateStr,
  endDateStr = '',
  scheduleMode,
  customSched = null,
  holidayMode = null,
  windowDays,
  cycles,
  primaryNew,
  returnNew = 0,
  thirdNew = 0,
  extraTrips,
  extraNew,
  perDayTrips,
  overrides,
  busFare = 0,
  suburbanFare = 0,
  metroLeg2Fare = 0,
}) {
  let totalDays = windowDays * cycles;
  if (endDateStr && endDateStr >= startDateStr) {
    const diff = Math.round((parseLocalDate(endDateStr) - parseLocalDate(startDateStr)) / 86400000);
    totalDays = Math.min(400, Math.max(1, diff + 1));
  }
  const days = [];
  for (let i = 0; i < totalDays; i++) {
    const dateStr = addDays(startDateStr, i);
    const cls = classifyDay(dateStr, scheduleMode, customSched, holidayMode);
    const hasOv = overrides && overrides.has(dateStr);
    days.push({
      index: i,
      dateStr,
      monthKey: dateStr.slice(0, 7),
      isCommute: hasOv ? Boolean(overrides.get(dateStr)) : cls.defaultCommute,
      dayType: cls.dayType,
      holidayName: cls.holidayName,
    });
  }

  const trips = [];
  // 额外出行：只按「本周期」的次数计（优先铺在非通勤日，每天最多先铺 2 次；若非通勤日不够再溢出均摊到全部日期）
  if (extraTrips > 0 && days.length > 0) {
    const windowSlice = days.slice(0, Math.min(windowDays, days.length));
    const offDays = windowSlice.filter((d) => !d.isCommute);
    let left = extraTrips;
    const pushExtra = (d) => {
      trips.push({
        day: d.index,
        dateStr: d.dateStr,
        monthKey: d.monthKey,
        cents: Math.round(extraNew * 100),
        busCents: 0,
        canUseCard: true,
        kind: 'extra',
      });
      left--;
    };
    for (let r = 0; r < 5 && left > 0 && offDays.length; r++) {
      for (const d of offDays) {
        if (left === 0) break;
        pushExtra(d);
      }
    }
    while (left > 0 && windowSlice.length) {
      for (const d of windowSlice) {
        if (left === 0) break;
        pushExtra(d);
      }
    }
  }

  for (const d of days) {
    if (!d.isCommute) continue;
    for (let k = 0; k < perDayTrips; k++) {
      // 第 2 趟（返程）与第 3 趟可单独设票价；0 表示与去程相同
      const legFare =
        k === 1 && returnNew > 0
          ? returnNew
          : k === 2 && thirdNew > 0
          ? thirdNew
          : primaryNew;
      if (legFare > 0) {
        trips.push({
          day: d.index,
          dateStr: d.dateStr,
          monthKey: d.monthKey,
          cents: Math.round(legFare * 100),
          busCents: Math.round(busFare * 100),
          busFirst: k % 2 === 0,
          canUseCard: true,
          kind: 'metro',
        });
      }
      if (suburbanFare > 0) {
        trips.push({
          day: d.index,
          dateStr: d.dateStr,
          monthKey: d.monthKey,
          cents: Math.round(suburbanFare * 100),
          busCents: 0,
          canUseCard: false,
          kind: 'suburban',
        });
        if (metroLeg2Fare > 0) {
          trips.push({
            day: d.index,
            dateStr: d.dateStr,
            monthKey: d.monthKey,
            cents: Math.round(metroLeg2Fare * 100),
            busCents: 0,
            canUseCard: true,
            kind: 'metro2',
          });
        }
      }
    }
  }

  // 同一天内排序稳定（市域段优先累加满额或常规段优先均确定）
  trips.sort((a, b) => a.day - b.day || (a.canUseCard === false ? -1 : b.canUseCard === false ? 1 : a.cents - b.cents));
  return { days, trips };
}

/**
 * 滚动 DP：逐趟决策 刷码 / 刷次卡 / 现买一张卡
 *
 * 状态 = (剩余次数, 失效日, 当月累计 1 角桶)。
 * 月份切换在层间直接通过 monthChanged 清零累计，不占编码位；
 * 整数 key 配合两轮帕累托剪枝（先按累计额、再按失效日），6~12 个月均 <130ms。
 */
const ACC_BUCKETS = 901; // 0..900（1 角 = 10 分，0..90.0 元）
const EXP_SPAN = 512; // 失效日支持到 ~480 天（12+ 个月不溢出）

function solveTrips(trips, { packs, validDays, priorMonthSpent, initRem = 0, initExp = -1, startMonthKey = '' }) {
  const accIdx = (cents) => Math.min(900, Math.floor(cents / 10));
  const enc = (rem, exp, aIdx) => (rem * EXP_SPAN + (exp + 1)) * ACC_BUCKETS + aIdx;

  const firstMonth = startMonthKey || trips[0].monthKey;
  const initAcc = Math.min(MONTHLY_THRESHOLD, Math.round(priorMonthSpent * 100));
  const safeInitRem = initRem > 0 && initExp >= 0 ? Math.min(90, Math.round(initRem)) : 0;
  const safeInitExp = safeInitRem > 0 ? Math.min(480, Math.round(initExp)) : -1;
  const initKey = enc(safeInitRem, safeInitExp, accIdx(initAcc));

  let cur = new Map([[initKey, { cost: 0, prev: -1, action: null }]]);
  const layers = [cur];
  let lastMonth = firstMonth;

  for (let i = 0; i < trips.length; i++) {
    const t = trips[i];
    const monthChanged = t.monthKey !== lastMonth;
    if (monthChanged) lastMonth = t.monthKey;

    const nxt = new Map();
    const put = (key, cost, prev, action) => {
      const old = nxt.get(key);
      if (!old || cost < old.cost) nxt.set(key, { cost, prev, action });
    };

    for (const [key, node] of cur) {
      const a0 = key % ACC_BUCKETS;
      let rest = (key - a0) / ACC_BUCKETS;
      const exp = (rest % EXP_SPAN) - 1;
      const rem = (rest - (rest % EXP_SPAN)) / EXP_SPAN;

      const aIdx = monthChanged ? 0 : a0;
      const accCents = aIdx * 10;
      const alive = rem > 0 && t.day <= exp;

      // 1) 刷码：区分 公交→地铁（先减 ¥1 再计满 90 与 9 折）vs 地铁→公交（地铁打折、公交减 ¥1）
      const { metroPay: pay, busPay, nextAcc: nacc } = calcCashTrip(t, accCents);
      put(enc(alive ? rem : 0, alive ? exp : -1, accIdx(nacc)), node.cost + pay + busPay, key, 'CASH');

      if (t.canUseCard !== false) {
        if (alive) {
          // 2) 刷次卡
          put(enc(rem - 1, rem - 1 > 0 ? exp : -1, aIdx), node.cost + t.busCents, key, 'CARD');
        } else {
          // 3) 手里没卡（或用完了）：现买一张
          for (const p of packs) {
            put(enc(p.n - 1, t.day + validDays, aIdx), node.cost + p.price * 100 + t.busCents, key, `BUY:${p.n}`);
          }
        }
      }
    }
    cur = pruneLayerInt(nxt);
    layers.push(cur);
  }

  let bestKey = -1;
  let best = Infinity;
  for (const [k, v] of cur) {
    if (v.cost < best) {
      best = v.cost;
      bestKey = k;
    }
  }

  const path = [];
  let key = bestKey;
  for (let i = trips.length; i >= 1; i--) {
    const node = layers[i].get(key);
    path.push({ trip: trips[i - 1], action: node.action });
    key = node.prev;
  }
  path.reverse();

  // 精确回放：用「分」重算一遍，得到真实支出
  const accByMonth = new Map();
  if (initAcc > 0) accByMonth.set(firstMonth, initAcc);
  let exactCost = 0;
  for (const step of path) {
    const m = step.trip.monthKey;
    const a = accByMonth.get(m) || 0;
    if (step.action.startsWith('BUY:')) {
      const pk = packs.find((p) => p.n === Number(step.action.slice(4)));
      exactCost += (pk ? pk.price * 100 : 0) + (step.trip.busCents || 0);
    } else if (step.action === 'CARD') {
      exactCost += step.trip.busCents || 0;
    } else if (step.action === 'CASH') {
      const { metroPay: pay, busPay, nextAcc } = calcCashTrip(step.trip, a);
      exactCost += pay + busPay;
      accByMonth.set(m, nextAcc);
    }
  }

  return { cost: exactCost, path };
}

/** 二维无损帕累托剪枝（Pass 1 按累计额，Pass 2 按失效日 exp） */
function pruneLayerInt(map) {
  if (map.size < 200) return map;

  // Pass 1: 同一 (rem, exp) 下，累计额越高且花费越少支配其余
  const g1 = new Map();
  for (const [key, node] of map) {
    const aIdx = key % ACC_BUCKETS;
    const gk = (key - aIdx) / ACC_BUCKETS;
    let arr = g1.get(gk);
    if (!arr) g1.set(gk, (arr = []));
    arr.push([aIdx, key, node]);
  }
  const mid = [];
  for (const arr of g1.values()) {
    if (arr.length > 1) arr.sort((a, b) => b[0] - a[0] || a[2].cost - b[2].cost);
    let bestCost = Infinity;
    for (const it of arr) {
      if (it[2].cost < bestCost) {
        bestCost = it[2].cost;
        mid.push(it);
      }
    }
  }

  // Pass 2: 同一 (rem, aIdx) 下，失效日越晚且花费越少支配其余
  const g2 = new Map();
  for (const it of mid) {
    const key = it[1];
    const aIdx = it[0];
    const rest = (key - aIdx) / ACC_BUCKETS;
    const exp = (rest % EXP_SPAN) - 1;
    const rem = (rest - (rest % EXP_SPAN)) / EXP_SPAN;
    const gk = rem * ACC_BUCKETS + aIdx;
    let arr = g2.get(gk);
    if (!arr) g2.set(gk, (arr = []));
    arr.push([exp, key, it[2]]);
  }
  const out = new Map();
  for (const arr of g2.values()) {
    if (arr.length > 1) arr.sort((a, b) => b[0] - a[0] || a[2].cost - b[2].cost);
    let bestCost = Infinity;
    for (const it of arr) {
      if (it[2].cost < bestCost) {
        bestCost = it[2].cost;
        out.set(it[1], it[2]);
      }
    }
  }
  return out;
}

/**
 * 主入口
 * @returns {{
 *   startDate:string, endDate:string, days:number, trips:number,
 *   cost:number, costPerTrip:number,
 *   buys:Array, cardTrips:number, cashTrips:number, cashCost:number,
 *   naiveCost:number, saveVsNaive:number, naiveDetail:Array
 * }}
 */
export function planMultiCycle({
  startDateStr,
  endDateStr = '',
  scheduleMode = 'standard',
  customSched = null,
  holidayMode = null,
  windowDays = 31,
  cycles = 2,
  primaryNew,
  returnNew = 0,
  thirdNew = 0,
  extraTrips = 0,
  extraNew = 4,
  perDayTrips = 2,
  priorMonthSpent = 0,
  overrides = null,
  busFare = 0,
  suburbanFare = 0,
  metroLeg2Fare = 0,
  existingRem = 0,
  existingExpDate = '',
  existingTier = 0,
  packs = PASS_PACKS,
  validDays = CARD_VALID_DAYS,
}) {
  const hasCustomEnd = Boolean(endDateStr && endDateStr >= startDateStr);
  const { days, trips } = buildTrips({
    startDateStr,
    endDateStr,
    scheduleMode,
    customSched,
    holidayMode,
    windowDays,
    cycles,
    primaryNew,
    returnNew,
    thirdNew,
    extraTrips,
    extraNew,
    perDayTrips,
    overrides,
    busFare,
    suburbanFare,
    metroLeg2Fare,
  });

  if (!trips.length) {
    return {
      startDate: startDateStr,
      endDate: days[days.length - 1]?.dateStr || startDateStr,
      hasCustomEnd,
      days: days.length,
      trips: 0,
      oneWayTrips: 0,
      cost: 0,
      costPerTrip: 0,
      costPerOneWay: 0,
      buys: [],
      cardTrips: 0,
      cashTrips: 0,
      cashCost: 0,
      suburbanTrips: 0,
      suburbanCost: 0,
      metroCashTrips: 0,
      busTrips: 0,
      busCost: 0,
      busAllCashCost: 0,
      naiveCost: 0,
      saveVsNaive: 0,
      naiveDetail: [],
    };
  }

  const initRem = existingRem > 0 && existingExpDate && existingExpDate >= startDateStr
    ? Math.min(90, Math.round(existingRem))
    : 0;
  const initExp = initRem > 0
    ? Math.min(480, Math.max(0, Math.round((parseLocalDate(existingExpDate) - parseLocalDate(startDateStr)) / 86400000)))
    : -1;

  const startMonthKey = startDateStr.slice(0, 7);
  const { cost, path } = solveTrips(trips, { packs, validDays, priorMonthSpent, initRem, initExp, startMonthKey });

  // 回溯成「买卡时间线」+ 分项统计（市域/公交/地铁现金）
  const buys = [];
  let cardTrips = 0;
  let cashTrips = 0;
  let cashCost = 0;
  let suburbanTrips = 0;
  let suburbanCost = 0;
  let metroCashTrips = 0;
  let busTrips = 0;
  let busCost = 0;
  let busAllCashCost = 0;

  const cashAccByMonth = new Map();
  const initPriorCents = priorMonthSpent ? Math.min(MONTHLY_THRESHOLD, Math.round(priorMonthSpent * 100)) : 0;
  if (initPriorCents > 0) cashAccByMonth.set(startMonthKey, initPriorCents);
  for (const step of path) {
    const a = step.action;
    const t = step.trip;
    if (t.busCents > 0) {
      busTrips++;
    }
    if (a.startsWith('BUY:')) {
      const n = Number(a.slice(4));
      const pack = packs.find((p) => p.n === n);
      const rec = {
        dateStr: t.dateStr,
        n,
        price: pack ? pack.price : 0,
        validToStr: addDays(t.dateStr, validDays),
        usedOutStr: null,
        leftover: 0,
      };
      buys.push(rec);
      cardTrips++;
      busCost += t.busCents || 0;
      continue;
    }
    if (a === 'CARD') {
      cardTrips++;
      busCost += t.busCents || 0;
      continue;
    }
    // CASH
    cashTrips++;
    const m = t.monthKey;
    const prevAcc = cashAccByMonth.get(m) || 0;
    const { metroPay: pay, busPay, nextAcc } = calcCashTrip(t, prevAcc);
    cashAccByMonth.set(m, nextAcc);
    cashCost += pay;
    busCost += busPay;
    if (t.kind === 'suburban') {
      suburbanTrips++;
      suburbanCost += pay;
    } else {
      metroCashTrips++;
    }
  }

  // 每张卡的剩余次数：只统计「这张卡在途期间」被刷掉的趟数（买卡那一趟也算一次）
  const endDate = days[days.length - 1].dateStr;
  const buyIdx = [];
  path.forEach((s, i) => {
    if (s.action.startsWith('BUY:')) buyIdx.push(i);
  });

  // 统计「手里已有次卡」在未来行程中的使用、作废与退票止损测算
  let existingSummary = null;
  if (initRem > 0) {
    const firstBuyIdx = buyIdx.length > 0 ? buyIdx[0] : path.length;
    let exUsed = 0;
    let exLastDate = null;
    let exCoveredCashCents = 0;
    for (let i = 0; i < firstBuyIdx; i++) {
      if (path[i].action === 'CARD') {
        exUsed++;
        exLastDate = path[i].trip.dateStr;
        exCoveredCashCents += path[i].trip.cents;
      }
    }
    const exWaste = Math.max(0, initRem - exUsed);
    const exUsedOutStr = exUsed >= initRem ? exLastDate : null;
    const exPack = packs.find((p) => p.n === existingTier) || null;
    let estRefundYuan = 0;
    let refundNetSaveYuan = 0;
    if (exPack && exWaste > 0) {
      const alreadyUsed = Math.max(0, exPack.n - initRem);
      const avgStdFare = returnNew > 0 ? (primaryNew + returnNew) / 2 : primaryNew;
      const estAlreadyUsedCents = Math.round(alreadyUsed * avgStdFare * 100);
      const estRefundCents = Math.max(0, exPack.price * 100 - estAlreadyUsedCents);
      estRefundYuan = Math.round(estRefundCents / 100);
      refundNetSaveYuan = Math.round((estRefundCents - exCoveredCashCents) / 100);
    }
    existingSummary = {
      tier: exPack ? exPack.n : 0,
      rem: initRem,
      expDate: existingExpDate,
      used: exUsed,
      waste: exWaste,
      usedOutStr: exUsedOutStr,
      estRefundYuan,
      refundNetSaveYuan,
      nextBuyDate: buys.length > 0 ? buys[0].dateStr : null,
      nextBuyTier: buys.length > 0 ? buys[0].n : null,
    };
  }
  const cardLastRideDate = [];
  const cardLastRideIdx = [];
  buys.forEach((b, k) => {
    const from = buyIdx[k];
    const to = k + 1 < buyIdx.length ? buyIdx[k + 1] : path.length;
    let used = 0;
    let lastUsedDate = null;
    let lastUsedIdx = from;
    for (let i = from; i < to; i++) {
      const a = path[i].action;
      if (i === from || a === 'CARD') {
        used++;
        lastUsedDate = path[i].trip.dateStr;
        lastUsedIdx = i;
      }
    }
    cardLastRideDate.push(lastUsedDate);
    cardLastRideIdx.push(lastUsedIdx);
    b.used = used;
    b.rem = b.n - used;
    b.leftover = Math.max(0, b.rem);
    b.usedOutStr = used >= b.n ? lastUsedDate : null;
    b.extendsPastEnd = b.validToStr > endDate;
    if (b.extendsPastEnd && b.leftover > 0) {
      let spillWorkDays = 0;
      let curDs = addDays(endDate, 1);
      while (curDs <= b.validToStr) {
        if (classifyDay(curDs, scheduleMode, customSched, holidayMode).defaultCommute) spillWorkDays++;
        curDs = addDays(curDs, 1);
      }
      const spillTrips = spillWorkDays * perDayTrips;
      b.spillUsed = Math.min(b.leftover, spillTrips);
      b.trueWaste = Math.max(0, b.leftover - b.spillUsed);
    } else {
      b.spillUsed = 0;
      b.trueWaste = b.leftover;
    }
  });

  const firstCycleEndDate = days[Math.min(windowDays - 1, days.length - 1)].dateStr;
  const earlyRenewInFirstCycle = buys.length >= 2 && buys[1].dateStr < buys[0].validToStr;

  const gapHolidays = [];
  const gapHolidaySet = new Set();
  const firstGapCashDates = [];
  const firstGapCashDateSet = new Set();
  let firstGapCashCount = 0;
  if (buys.length >= 2) {
    for (let i = buyIdx[0] + 1; i < buyIdx[1]; i++) {
      if (path[i].action === 'CASH') {
        firstGapCashCount++;
        if (!firstGapCashDateSet.has(path[i].trip.dateStr)) {
          firstGapCashDateSet.add(path[i].trip.dateStr);
          firstGapCashDates.push(path[i].trip.dateStr);
        }
      }
    }
    const scanStart = cardLastRideDate[0] || buys[0].dateStr;
    let curDs = addDays(scanStart, 1);
    while (curDs < buys[1].dateStr) {
      const cls = classifyDay(curDs, scheduleMode, customSched, holidayMode);
      if (cls.dayType === 'holiday' && cls.holidayName && !gapHolidaySet.has(cls.holidayName)) {
        gapHolidaySet.add(cls.holidayName);
        gapHolidays.push(cls.holidayName);
      }
      curDs = addDays(curDs, 1);
    }
  }

  // 为每张卡补充前置空档 / 节假日信息（用于 4 个月滚动时间线内联说明）
  const collectHolidaysBetween = (startExclusive, endExclusive) => {
    const out = [];
    const seen = new Set();
    let curDs = addDays(startExclusive, 1);
    while (curDs < endExclusive) {
      const cls = classifyDay(curDs, scheduleMode, customSched, holidayMode);
      if (cls.dayType === 'holiday' && cls.holidayName && !seen.has(cls.holidayName)) {
        seen.add(cls.holidayName);
        out.push(cls.holidayName);
      }
      curDs = addDays(curDs, 1);
    }
    return out;
  };
  buys.forEach((b, k) => {
    if (k === 0) {
      let preCashCount = 0;
      for (let i = 0; i < buyIdx[0]; i++) {
        if (path[i].action === 'CASH' && path[i].trip.canUseCard !== false && path[i].trip.dateStr < b.dateStr) {
          preCashCount++;
        }
      }
      b.preCashCount = preCashCount;
      b.preHolidays = b.dateStr > startDateStr ? collectHolidaysBetween(addDays(startDateStr, -1), b.dateStr) : [];
      b.gapCashCount = 0;
      b.gapHolidays = [];
    } else {
      let gc = 0;
      const gapStartIdx = (cardLastRideIdx[k - 1] ?? buyIdx[k - 1]) + 1;
      for (let i = gapStartIdx; i < buyIdx[k]; i++) {
        if (path[i].action === 'CASH' && path[i].trip.canUseCard !== false) {
          gc++;
        }
      }
      b.preCashCount = 0;
      b.preHolidays = [];
      b.gapCashCount = gc;
      b.gapHolidays = collectHolidaysBetween(cardLastRideDate[k - 1] || buys[k - 1].dateStr, b.dateStr);
    }
  });

  // 对照：沿用「每 31 天各买一张最优卡」的老口径
  const naiveDetail = [];
  let naiveCost = 0;
  for (let c = 0; c < cycles; c++) {
    const segStart = addDays(startDateStr, c * windowDays);
    const cycleDays = days.filter((d) => d.index >= c * windowDays && d.index < (c + 1) * windowDays);
    // 用与页面同源的 evaluateCycle 计算该周期的单卡最优
    const ev = evaluateCycle({
      days: cycleDays.map((d) => ({ ...d, monthNum: Number(d.monthKey.slice(5)), dayOfMonth: Number(d.dateStr.slice(8)) })),
      primaryOld: primaryNew,
      primaryNew,
      returnNew,
      perDayTrips,
      thirdNew,
      extraTrips: c === 0 ? extraTrips : 0,
      extraNew,
      priorMonthSpent: c === 0 ? priorMonthSpent : 0,
    });
    naiveCost += ev.best.cost;
    naiveDetail.push({ segStart, best: ev.best, cost: ev.best.cost, trips: ev.totalTrips });
  }

  // 全程刷码对照（含跨自然月满 90 元 9 折）
  let cashAllCost = 0;
  let cashAllAcc = initPriorCents;
  let cashAllMonth = startMonthKey;
  for (const t of trips) {
    if (t.monthKey !== cashAllMonth) {
      cashAllAcc = 0;
      cashAllMonth = t.monthKey;
    }
    const { metroPay: pay, busPay, nextAcc } = calcCashTrip(t, cashAllAcc);
    cashAllCost += pay + busPay;
    busAllCashCost += busPay;
    cashAllAcc = nextAcc;
  }

  const oneWayTrips = suburbanTrips > 0
    ? suburbanTrips + trips.filter((t) => t.kind === 'extra').length
    : trips.length;

  return {
    startDate: startDateStr,
    endDate,
    hasCustomEnd,
    firstCycleEndDate,
    earlyRenewInFirstCycle,
    gapHolidays,
    firstGapCashCount,
    firstGapCashDates,
    days: days.length,
    trips: trips.length,
    oneWayTrips,
    cost,
    costPerTrip: cost / trips.length,
    costPerOneWay: oneWayTrips > 0 ? cost / oneWayTrips : 0,
    buys,
    cardTrips,
    cashTrips,
    cashCost,
    cashAllCost,
    suburbanTrips,
    suburbanCost,
    metroCashTrips,
    busTrips,
    busCost,
    busAllCashCost,
    naiveCost: Math.round(naiveCost * 100) / 100,
    saveVsNaive: Math.round((naiveCost - cost / 100) * 100) / 100,
    naiveDetail,
    existingSummary,
  };
}
