/**
 * 上海地铁 2026.12.01 新旧票价引擎与通勤最优购票算法
 * 依据：沪交财〔2026〕477 号 & 申通地铁 2026-11-23 运营公告
 */

export const NEW_BANDS = [
  [4, 3],
  [8, 4],
  [12, 5],
  [16, 6],
  [23, 7],
  [30, 8],
  [40, 9],
  [50, 10],
];

export const OLD_BANDS = [
  [6, 3],
  [16, 4],
  [26, 5],
  [36, 6],
  [46, 7],
  [56, 8],
  [66, 9],
];

export const NEW_CUTOFFS = [4, 8, 12, 16, 23, 30, 40, 50, 65, 80, 95, 110, 125];

export const PASS_PACKS = [
  { n: 35, price: 190, label: '35 次计次票' },
  { n: 45, price: 210, label: '45 次计次票' },
  { n: 60, price: 270, label: '60 次计次票' },
  { n: 90, price: 390, label: '90 次计次票' },
];

export function calcOldFare(km) {
  for (const [up, p] of OLD_BANDS) {
    if (km <= up) return p;
  }
  return 9 + Math.ceil((km - 66) / 10);
}

export function calcNewFare(km) {
  for (const [up, p] of NEW_BANDS) {
    if (km <= up) return p;
  }
  return 10 + Math.ceil((km - 50) / 15);
}

/**
 * 判断里程是否落在任意新规阶梯分界线 ±0.35km 内
 */
export function checkBoundary(km) {
  for (const c of NEW_CUTOFFS) {
    const diff = km - c;
    if (Math.abs(diff) <= 0.35) {
      return {
        near: true,
        cutoff: c,
        diff,
      };
    }
  }
  return { near: false, cutoff: null, diff: 0 };
}

/**
 * 按次序模拟自然月累计满 threshold 元后，后续乘次享 9 折
 * @param {number[]} fares 按顺序排列的单程票价数组
 * @param {number} threshold 满额门槛（旧 70，新 90）
 */
export function calcDiscountedTotal(fares, threshold) {
  let acc = 0;
  let total = 0;
  for (const f of fares) {
    if (acc >= threshold) {
      total += f * 0.9;
    } else {
      total += f;
    }
    acc += f;
  }
  return Math.round(total * 100) / 100;
}

function buildTripArray(primaryFare, primaryTrips, secondaryFare, secondaryTrips) {
  const arr = [];
  for (let i = 0; i < primaryTrips; i++) arr.push(primaryFare);
  for (let i = 0; i < secondaryTrips; i++) arr.push(secondaryFare);
  return arr;
}

/**
 * 个人通勤全局最优购票决策器
 * 对比：
 *  1) 旧规实际支出（含满 70 元打 9 折）
 *  2) 新规全价直刷
 *  3) 新规满 90 元打 9 折（全支付渠道）
 *  4) 4 档纯计次票（35 / 45 / 60 / 90 次）
 *  5) 「计次票 + 散票（高价优先抵扣）」及多卡组合最优解
 */
export function optimizeCommute({
  primaryOld,
  primaryNew,
  primaryTrips,
  secondaryOld = 0,
  secondaryNew = 0,
  secondaryTrips = 0,
}) {
  const totalTrips = primaryTrips + secondaryTrips;
  const oldFares = buildTripArray(primaryOld, primaryTrips, secondaryOld, secondaryTrips);
  const newFares = buildTripArray(primaryNew, primaryTrips, secondaryNew, secondaryTrips);

  // 散票按降序排列，用于高价优先用计次票抵扣
  const newFaresDesc = [...newFares].sort((a, b) => b - a);

  const oldActual = calcDiscountedTotal(oldFares, 70);
  const oldFull = oldFares.reduce((s, x) => s + x, 0);
  const newFull = newFares.reduce((s, x) => s + x, 0);
  const newPayAsYouGo = calcDiscountedTotal(newFares, 90);

  const plans = [
    {
      id: 'payg',
      name: '满 90 元享 9 折（常规刷码/刷卡）',
      shortName: '满 90 打 9 折',
      cost: newPayAsYouGo,
      detail:
        newFull >= 90
          ? `原价 ¥${newFull}，累计满 ¥90 后后续 9 折`
          : `未满 ¥90 门槛，按原价支付 ¥${newFull}`,
      kind: 'payg',
    },
  ];

  // 单张计次票（含超出次数按散票补齐，优先用计次票抵扣高票价行程）
  for (const pack of PASS_PACKS) {
    const extraFares = totalTrips > pack.n ? newFaresDesc.slice(pack.n) : [];
    const extraCost = calcDiscountedTotal(extraFares, 90);
    const totalCost = Math.round((pack.price + extraCost) * 100) / 100;
    const isPure = totalTrips <= pack.n;
    const wasted = isPure ? pack.n - totalTrips : 0;

    plans.push({
      id: `pack_${pack.n}`,
      name: isPure ? pack.label : `${pack.label} + ${extraFares.length} 次散票`,
      shortName: isPure ? `${pack.n} 次计次票` : `${pack.n}次票+散票`,
      cost: totalCost,
      packN: pack.n,
      packPrice: pack.price,
      extraCount: extraFares.length,
      extraCost,
      wasted,
      detail: isPure
        ? `折合 ¥${(pack.price / Math.max(1, totalTrips)).toFixed(2)}/次（${
            wasted > 0 ? `余 ${wasted} 次` : '刚好用完'
          }）`
        : `${pack.label} ¥${pack.price} 抵扣高价行程 + ${extraFares.length} 次散票 ¥${extraCost}`,
      kind: isPure ? 'pack' : 'hybrid',
    });
  }

  // 若总次数 > 90，补充两张计次票组合（如 90+35 / 60+45 / 45+45 / 60+60）
  if (totalTrips > 90) {
    const combos = [
      [PASS_PACKS[1], PASS_PACKS[1]], // 45+45=90
      [PASS_PACKS[1], PASS_PACKS[2]], // 45+60=105
      [PASS_PACKS[2], PASS_PACKS[2]], // 60+60=120
      [PASS_PACKS[3], PASS_PACKS[0]], // 90+35=125
      [PASS_PACKS[3], PASS_PACKS[1]], // 90+45=135
    ];
    for (const [p1, p2] of combos) {
      const cap = p1.n + p2.n;
      const extraFares = totalTrips > cap ? newFaresDesc.slice(cap) : [];
      const extraCost = calcDiscountedTotal(extraFares, 90);
      const totalCost = Math.round((p1.price + p2.price + extraCost) * 100) / 100;
      plans.push({
        id: `combo_${p1.n}_${p2.n}`,
        name:
          extraFares.length === 0
            ? `${p1.n}次 + ${p2.n}次计次票`
            : `${p1.n}次 + ${p2.n}次 + ${extraFares.length}次散票`,
        shortName: `${p1.n}+${p2.n}次组合`,
        cost: totalCost,
        detail: `两张计次票共 ${cap} 次（¥${p1.price + p2.price}）${
          extraFares.length ? ` + 散票 ¥${extraCost}` : ''
        }`,
        kind: 'combo',
      });
    }
  }

  // 排序：价格优先，若价格相同优先选择门槛更简单/无剩余浪费的方案
  const sorted = [...plans].sort((a, b) => {
    if (Math.abs(a.cost - b.cost) > 0.01) return a.cost - b.cost;
    return a.id === 'payg' ? -1 : 1;
  });

  const best = sorted[0];
  const saveVsPayg = Math.round((newPayAsYouGo - best.cost) * 100) / 100;
  const deltaVsOldActual = Math.round((best.cost - oldActual) * 100) / 100;
  const deltaPaygVsOld = Math.round((newPayAsYouGo - oldActual) * 100) / 100;

  // 动态防坑提示
  const tips = [];
  if (best.kind === 'pack' || best.kind === 'hybrid' || best.kind === 'combo') {
    tips.push('计次票规则为「激活当日及之后 30 个自然日运营时段内有效」（因自然日须满 24 小时，实际日历覆盖 31 个日期），建议挑周一首次刷码激活，可多覆盖 1–2 个工作日。');
    tips.push('计次票与“满 90 元打 9 折”不可叠加，且必须本人实名使用，每自然年最多退票 3 次。');
    if (best.kind === 'hybrid') {
      tips.push('若你有两条不同票价的路线，记得用计次票刷高票价路线，低票价短途单独买散票。');
    }
  } else {
    tips.push('必须始终使用同一支付渠道（如固定用 Metro 大都会乘车码或同一张交通卡），跨渠道不累计满 90 元。');
    tips.push('满 90 元优惠按自然月累计、跨月清零，支持市域机场线但不含磁浮线与金山铁路。');
  }

  return {
    totalTrips,
    oldFull,
    oldActual,
    newFull,
    newPayAsYouGo,
    plans,
    sortedPlans: sorted,
    best,
    saveVsPayg,
    deltaVsOldActual,
    deltaPaygVsOld,
    tips,
  };
}
