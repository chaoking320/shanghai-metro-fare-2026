/**
 * 12 个月滚动 DP 精算 Web Worker
 * - 将跨周期动态规划计算移出主线程，避免长区间拖动滑杆或切换参数时卡顿
 */
import { planMultiCycle } from '../core/multiCycleEngine.js';
import { mergeRuntimeCalendarOverrides } from '../core/calendarEngine.js';

self.onmessage = (e) => {
  const { reqId, params, calendarOverrides } = e.data || {};
  try {
    if (calendarOverrides) {
      mergeRuntimeCalendarOverrides(calendarOverrides);
    }
    const overrides = Array.isArray(params?.overrideEntries)
      ? new Map(params.overrideEntries)
      : new Map();
    const result = planMultiCycle({ ...params, overrides });
    self.postMessage({ reqId, ok: true, result });
  } catch (err) {
    self.postMessage({ reqId, ok: false, error: String(err?.message || err) });
  }
};
