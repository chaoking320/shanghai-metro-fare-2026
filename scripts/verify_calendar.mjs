import assert from 'node:assert/strict';
import {
  buildCycleCalendar,
  evaluateCycle,
  findOptimalStartDate,
  buildYearOverview,
  getWeekday,
} from '../src/core/calendarEngine.js';

// 1. 验证 2027 关键节日星期几
assert.equal(getWeekday('2027-01-01'), 5); // 周五
assert.equal(getWeekday('2027-02-05'), 5); // 春节除夕 周五
assert.equal(getWeekday('2027-01-31'), 0); // 春节调休周日
assert.equal(getWeekday('2027-02-14'), 0); // 春节后复工调休周日
assert.equal(getWeekday('2027-05-01'), 6); // 五一 周六
assert.equal(getWeekday('2027-10-01'), 5); // 国庆 周五

// 2. 验证 30天 vs 31天口径
const d30 = buildCycleCalendar({ startDateStr: '2026-12-01', windowDays: 30 });
const d31 = buildCycleCalendar({ startDateStr: '2026-12-01', windowDays: 31 });
assert.equal(d30.length, 30);
assert.equal(d30[29].dateStr, '2026-12-30');
assert.equal(d31.length, 31);
assert.equal(d31[30].dateStr, '2026-12-31');

// 3. 验证 2027 春节档错峰避假推荐：从 2027-01-20 开卡 vs 延后到 2027-02-14 复工首日开卡
const cnyBase = evaluateCycle({
  days: buildCycleCalendar({ startDateStr: '2027-01-20', windowDays: 30 }),
  primaryOld: 5,
  primaryNew: 8,
});
const cnyOpt = findOptimalStartDate({
  startDateStr: '2027-01-20',
  windowDays: 30,
  primaryOld: 5,
  primaryNew: 8,
});
console.log('CNY 2027-01-20 workDays:', cnyBase.commuteDaysCount, 'opt:', cnyOpt);
assert.ok(cnyOpt && cnyOpt.gain >= 4, 'Should recommend delaying activation past CNY holiday');
assert.equal(cnyOpt.candStart, '2027-02-14');

// 4. 验证 2027 五一档跨月满 90 清零：4月15日起 30天（跨4月与5月）
const mayDays = buildCycleCalendar({ startDateStr: '2027-04-15', windowDays: 30 });
const mayEval = evaluateCycle({ days: mayDays, primaryOld: 5, primaryNew: 8 });
console.log('May 2027-04-15 breakdown:', mayEval.monthBreakdown, 'best:', mayEval.best.name, mayEval.best.cost);
assert.equal(mayEval.monthBreakdown.length, 2);
assert.equal(mayEval.monthBreakdown[0].monthKey, '2027-04');
assert.equal(mayEval.monthBreakdown[1].monthKey, '2027-05');

// 5. 全年 13 个月总览无异常
const year = buildYearOverview({ primaryOld: 5, primaryNew: 8 });
assert.equal(year.length, 13);
for (const m of year) {
  assert.ok(!Number.isNaN(m.best.cost) && m.best.cost > 0, `Invalid month cost: ${JSON.stringify(m)}`);
}
console.log('ALL CALENDAR ENGINE TESTS PASSED!');
