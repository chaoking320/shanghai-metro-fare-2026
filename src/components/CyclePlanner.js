/**
 * 智能日历周期购票规划器（Tab 1 核心主角）
 * - 默认首屏以「已知单程新票价」大按钮为主入口，3 秒算出最省买票策略
 * - 不知道票价时，点「不知道票价？查起止站 ▾」原地展开紧凑查站抽屉（含马陆、淞虹路常用站）
 * - PC 端左控+日历、右结论并排；H5 端自动结论前置，日历退至结论下方微调
 */
import {
  addDays,
  buildCycleCalendar,
  buildYearOverview,
  evaluateCycle,
  findOptimalStartDate,
  formatLocalDate,
  parseLocalDate,
  getQuickDateShortcuts,
  HOLIDAY_MODES,
  HOLIDAYS_2026,
  ADJUST_WORKDAYS_2026,
  HOLIDAYS_2027,
  ADJUST_WORKDAYS_2027,
} from '../core/calendarEngine.js';
import { planMultiCycle } from '../core/multiCycleEngine.js';
import { createDropdownNav } from '../core/dropdownNav.js';
import { trackEvent } from '../core/tracker.js';
import { getMetroMemberState, openMetroLoginModal, scheduleMetroProfilesPush } from '../core/memberSync.js';

const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];
const FARE_BUTTONS = [3, 4, 5, 6, 7, 8, 9, 10, 11];
const LONG_FARE_CHOICES = [12, 13, 14, 15];
const EXTRA_FARE_CHOICES = [3, 4, 5, 6, 7, 8, 9];
const HOT_STATIONS = [
  '人民广场', '虹桥火车站', '陆家嘴', '徐家汇', '世纪大道',
  '静安寺', '上海火车站', '迪士尼', '马陆', '淞虹路',
];
const DRAWER_PRESETS = [
  { label: '人民广场 → 陆家嘴', o: '人民广场', d: '陆家嘴' },
  { label: '虹桥火车站 → 南京东路', o: '虹桥火车站', d: '南京东路' },
  { label: '人民广场 → 迪士尼', o: '人民广场', d: '迪士尼' },
  { label: '西岑 → 滴水湖', o: '西岑', d: '滴水湖' },
  { label: '马陆 → 淞虹路', o: '马陆', d: '淞虹路' },
];
const PROFILES_STORAGE_KEY = 'sh_metro_2026_saved_profiles';

function loadSavedProfiles() {
  try {
    const arr = JSON.parse(localStorage.getItem(PROFILES_STORAGE_KEY) || '[]');
    return Array.isArray(arr) ? arr.slice(0, 4) : [];
  } catch {
    return [];
  }
}

function saveSavedProfiles(list) {
  try {
    localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify((list || []).slice(0, 4)));
  } catch {}
}

function escapeProfileHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function inferOldFare(newFare) {
  if (newFare <= 4) return newFare;
  if (newFare === 5) return 4;
  if (newFare === 6) return 4;
  if (newFare === 7) return 5;
  if (newFare === 8) return 5;
  if (newFare === 9) return 6;
  if (newFare === 10) return 7;
  if (newFare === 11) return 8;
  if (newFare === 12) return 9;
  if (newFare === 13) return 10;
  if (newFare === 14) return 11;
  if (newFare === 15) return 12;
  return Math.max(3, newFare - 2);
}

export function createCyclePlanner(
  mountEl,
  {
    data,
    initialPrefs = {},
    isSharedUrl = false,
    onStateChange,
    onResultUpdate,
    onOpenShare,
    onCopyShareLink,
    getShareUrl,
    onSelectRoute,
    onJumpToMap,
    onOpenPassAdvisor,
  }
) {
  const todayStr = formatLocalDate(new Date());
  const defaultStart = todayStr < '2026-12-01' ? '2026-12-01' : todayStr;
  const stationByName = new Map(data.stations.map((s) => [s.n, s]));

  const initNewFare = initialPrefs.primaryNew ?? 8;
  const initOldFare = initialPrefs.primaryOld ?? inferOldFare(initNewFare);

  const state = {
    startDateStr: initialPrefs.startDateStr || defaultStart,
    windowDays: 31,
    scheduleMode: initialPrefs.scheduleMode || 'standard',
    primaryOld: initOldFare,
    primaryNew: initNewFare,
    extraTrips: initialPrefs.extraTrips ?? 0,
    extraNew: initialPrefs.extraNew ?? 4,
    returnNew: initialPrefs.returnNew ?? 0, // 0 = 返程与去程票价相同
    perDayTrips: [1, 2, 3].includes(initialPrefs.perDayTrips) ? initialPrefs.perDayTrips : 2, // 1 = 单程 | 2 = 往返 | 3 = 早中晚3趟
    thirdNew: initialPrefs.thirdNew ?? 0, // 0 = 第3趟与去程票价相同
    leaveDays: initialPrefs.leaveDays ?? 0,
    priorMonthSpent: initialPrefs.priorMonthSpent ?? 0,
    endDateStr: initialPrefs.endDateStr || '',
    holidayMode: HOLIDAY_MODES.includes(initialPrefs.holidayMode)
      ? initialPrefs.holidayMode
      : initialPrefs.customSched && initialPrefs.customSched.skipHolidays === false
        ? 'none'
        : 'full',
    customSched: initialPrefs.customSched
      ? {
          kind: initialPrefs.customSched.kind === 'rotation' ? 'rotation' : 'weekdays',
          weekdays: Array.isArray(initialPrefs.customSched.weekdays) ? [...initialPrefs.customSched.weekdays] : [1, 2, 3, 4],
          workDays: initialPrefs.customSched.workDays ?? 1,
          restDays: initialPrefs.customSched.restDays ?? 1,
          skipHolidays: initialPrefs.customSched.skipHolidays !== false,
        }
      : {
          kind: 'weekdays', // 'weekdays' | 'rotation'
          weekdays: [1, 2, 3, 4], // 默认每周4天（一二三四）
          workDays: 1,
          restDays: 1,
          skipHolidays: true,
        },
    transferMode: initialPrefs.transferMode || 'none', // 'none' | 'bus' | 'suburban'
    suburbanFare: initialPrefs.suburbanFare ?? 12,
    metroLeg2Fare: initialPrefs.metroLeg2Fare ?? 0,
    routeLabel: initialPrefs.routeLabel || `单程 ¥${initNewFare}（推算旧 ¥${initOldFare} → 新 ¥${initNewFare}）`,
    boundRouteText: '', // 例如 '马陆 → 淞虹路'
    drawerOriginId: null,
    drawerDestId: null,
    customOverrides: new Map(Array.isArray(initialPrefs.customOverrides) ? initialPrefs.customOverrides : []),
  };
  let endClampedMsg = '';
  let calPage = 0;
  let multiExpanded = false;
  let savedProfiles = loadSavedProfiles();
  let activeProfileId = '';
  let showProfileForm = false;

  mountEl.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>下个周期买什么票最省？</h2>
        <p id="cp-route-desc">选单程新票价与出发日期，结合 2027 节假日调休与跨月清零规则直接算最省方案。</p>
      </div>
      <div class="cp-head-right">
        <div class="cp-fare-pill-bar">
          <span class="cp-fare-tag">当前单程：</span>
          <span class="cp-fare-vals" id="cp-fare-vals">旧 ¥5 → 新 ¥8</span>
        </div>
        <button type="button" class="cp-tool-btn" id="cp-open-pass-advisor" title="手里已有次卡？算算余次够不够、出差退卡划不划算">🎫 余卡/退卡</button>
        <button type="button" class="cp-tool-btn" id="cp-head-save-btn" title="保存当前方案方便随时切换">💾 存方案</button>
      </div>
    </div>

    <div class="cp-profiles-bar" id="cp-profiles-bar" hidden></div>

    <div class="cp-grid">
      <!-- 区域 1：单程价主选择 + 按需查站抽屉 + 极简档期控件 -->
      <div class="cp-controls-area">
        <div class="cp-fare-hero">
          <div class="cp-fare-hero-head">
            <div class="cp-fare-hero-title">
              <span>1. 选单程新票价</span>
              <span id="cp-bound-route-badge" class="cp-route-tag" hidden></span>
              <button type="button" class="topbar-link-btn" id="cp-goto-map-mini" style="font-size:12px" hidden>看地图路线 →</button>
            </div>
            <button type="button" class="cp-lookup-toggle" id="cp-lookup-toggle">📍 不知道票价？查起止站 ▾</button>
          </div>

          <div class="cp-fare-grid" id="cp-fare-grid">
            ${FARE_BUTTONS.map(
              (f) => `<button type="button" class="cp-fare-btn ${f === state.primaryNew ? 'active' : ''}" data-fare="${f}">¥${f}</button>`
            ).join('')}
            <button type="button" class="cp-fare-btn cp-fare-more-btn ${LONG_FARE_CHOICES.includes(state.primaryNew) ? 'active' : ''}" id="cp-btn-more-fares">
              ${LONG_FARE_CHOICES.includes(state.primaryNew) ? `¥${state.primaryNew}` : '12+ ▾'}
            </button>
          </div>

          <!-- 12~15元长途折叠抽屉 -->
          <div class="cp-long-fare-drawer" id="cp-long-fare-drawer" ${LONG_FARE_CHOICES.includes(state.primaryNew) ? '' : 'hidden'}>
            <div class="cp-long-fare-head">
              <span>🚄 远郊长途 / 极限单程（12~15 元）：</span>
              <button type="button" class="cp-long-fare-close" id="cp-long-fare-close">收起 ▴</button>
            </div>
            <div class="cp-long-fare-grid">
              ${LONG_FARE_CHOICES.map(
                (f) => `<button type="button" class="cp-fare-btn cp-fare-sub ${f === state.primaryNew ? 'active' : ''}" data-fare="${f}">¥${f}${f === 15 ? '<span class="cp-cap-sub">封顶</span>' : ''}</button>`
              ).join('')}
            </div>
          </div>

          <!-- 按需展开的查站抽屉 -->
          <div class="cp-lookup-drawer" id="cp-lookup-drawer" hidden>
            <div class="cp-lookup-presets" style="margin-top:0;margin-bottom:8px">
              ${DRAWER_PRESETS.map(
                (p, i) => `<button type="button" class="quick-pill" data-dpreset="${i}">${p.label}</button>`
              ).join('')}
            </div>
            <div class="cp-lookup-row">
              <div class="st-input-wrap">
                <span class="st-input-label origin">起点</span>
                <input type="text" class="st-input" id="cp-in-origin" placeholder="站名 / 拼音 (如 rmgc)" autocomplete="off" />
                <div class="st-dropdown" id="cp-drop-origin" hidden></div>
              </div>
              <button type="button" class="cp-mini-swap" id="cp-mini-swap" title="互换">⇄</button>
              <div class="st-input-wrap">
                <span class="st-input-label dest">终点</span>
                <input type="text" class="st-input" id="cp-in-dest" placeholder="到达站 (如 ljz)" autocomplete="off" />
                <div class="st-dropdown" id="cp-drop-dest" hidden></div>
              </div>
            </div>
          </div>
        </div>

        <div class="cp-controls">
          <div class="cp-date-focus-box" id="cp-date-focus-box">
            <div class="cp-date-focus-head">
              <label class="cp-date-title" id="cp-date-title" for="cp-start-date">📅 2. 开卡日</label>
              <span class="cp-date-range-badge" id="cp-date-range-badge"></span>
            </div>
            <div class="cp-date-focus-row">
              <input type="date" id="cp-start-date" class="cp-date-input" value="${state.startDateStr}" min="2026-12-01" max="2027-12-31" />
              <div class="cp-scene-pills">
                ${getQuickDateShortcuts()
                  .slice(0, 2)
                  .map((s) => `<button type="button" class="quick-pill" data-scene="${s.date}">${s.label}</button>`)
                  .join('')}
              </div>
            </div>
            <span id="cp-start-clamp-tip" class="cp-clamp-tip" hidden></span>
          </div>

          <div class="cp-ctrl-row cp-sched-row">
            <label class="cp-label">通勤规律</label>
            <div class="seg-group" id="cp-sched-switch">
              <button type="button" class="seg-btn ${state.scheduleMode === 'standard' ? 'active' : ''}" data-sched="standard">双休</button>
              <button type="button" class="seg-btn ${state.scheduleMode === 'altSat' ? 'active' : ''}" data-sched="altSat">大小周</button>
              <button type="button" class="seg-btn ${state.scheduleMode === 'singleOff' ? 'active' : ''}" data-sched="singleOff">做六休一</button>
              <button type="button" class="seg-btn ${state.scheduleMode === 'custom' ? 'active' : ''}" data-sched="custom">自定义 ▾</button>
            </div>
            <button type="button" class="cp-noadj-chip ${state.holidayMode === 'noAdjust' ? 'active' : ''}" id="cp-noadj-chip" aria-pressed="${state.holidayMode === 'noAdjust'}">不调休</button>
          </div>

          <!-- 自定义排班面板（每周3/4天、做一休一、做二休二等全覆盖） -->
          <div class="cp-custom-sched" id="cp-custom-sched-box" hidden>
            <div class="cp-cs-head">
              <div class="seg-group cp-cs-tabs" id="cp-cs-kind">
                <button type="button" class="seg-btn active" data-cskind="weekdays">按星期</button>
                <button type="button" class="seg-btn" data-cskind="rotation">按轮班（做X休Y）</button>
              </div>
              <div class="cp-cs-presets" id="cp-cs-presets-wd">
                <button type="button" class="quick-pill" data-wdpreset="4">每周4天</button>
                <button type="button" class="quick-pill" data-wdpreset="3">每周3天</button>
              </div>
              <div class="cp-cs-presets" id="cp-cs-presets-rot" hidden>
                <button type="button" class="quick-pill" data-rot="1,1">做1休1</button>
                <button type="button" class="quick-pill" data-rot="2,2">做2休2</button>
                <button type="button" class="quick-pill" data-rot="4,2">做4休2</button>
              </div>
            </div>
            <div class="cp-wd-pills" id="cp-cs-wd-pane">
              ${[
                [1, '一'], [2, '二'], [3, '三'], [4, '四'], [5, '五'], [6, '六'], [0, '日'],
              ]
                .map(
                  ([wd, label]) =>
                    `<button type="button" class="cp-wd-pill ${state.customSched.weekdays.includes(wd) ? 'active' : ''}" data-wd="${wd}">周${label}</button>`
                )
                .join('')}
            </div>
            <div class="cp-rot-row" id="cp-cs-rot-pane" hidden>
              <span>做</span>
              <input type="number" id="cp-rot-work" min="1" max="14" value="${state.customSched.workDays}" class="cp-num-in cp-num-sm" />
              <span>天 · 休</span>
              <input type="number" id="cp-rot-rest" min="1" max="14" value="${state.customSched.restDays}" class="cp-num-in cp-num-sm" />
              <span>天</span>
            </div>
          </div>

          <details class="cp-advanced">
            <summary>
              <span class="cp-adv-sum-main">⚙️ 更多微调</span>
              <span class="cp-adv-sum-sub">换公交/市域 · 已刷 · 返程/趟数</span>
              <span class="cp-adv-badge" id="cp-adv-badge" hidden></span>
            </summary>
            <div class="cp-adv-body">
              <div class="cp-ctrl-row">
                <span class="cp-label">换乘</span>
                <div class="seg-group" id="cp-transfer-switch">
                  <button type="button" class="seg-btn active" data-tmode="none">无</button>
                  <button type="button" class="seg-btn" data-tmode="bus">+公交</button>
                  <button type="button" class="seg-btn" data-tmode="suburban">+市域机场线</button>
                </div>
              </div>
              <div class="cp-transfer-hint" id="cp-bus-hint" hidden>
                公交⇄地铁 120 分钟内立减 ¥1：往返按「去程公交→地铁（地铁先减 ¥1 再计满 90 与 9 折）+ 返程地铁→公交（地铁正常打折、公交减 ¥1）」精算；刷次卡不享该优惠。
              </div>
              <div class="cp-suburban-box" id="cp-suburban-box" hidden>
                <div class="cp-ctrl-row">
                  <label class="cp-label" for="cp-suburban-fare">市域段单程 ¥</label>
                  <input type="number" id="cp-suburban-fare" min="4" max="26" value="${state.suburbanFare}" class="cp-num-in cp-num-sm" />
                  <div class="quick-fare-group" id="cp-suburban-chips">
                    ${[6, 10, 12, 16, 26]
                      .map(
                        (f) => `<button type="button" class="quick-fare-chip ${f === state.suburbanFare ? 'active' : ''}" data-sfare="${f}">¥${f}</button>`
                      )
                      .join('')}
                  </div>
                </div>
                <div class="cp-ctrl-row">
                  <span class="cp-label">市域另一端还有地铁？</span>
                  <div class="quick-fare-group" id="cp-metro2-chips">
                    ${[0, 3, 4, 5, 6, 7, 8]
                      .map(
                        (f) =>
                          `<button type="button" class="quick-fare-chip ${f === state.metroLeg2Fare ? 'active' : ''}" data-m2fare="${f}">${f === 0 ? '无' : `¥${f}`}</button>`
                      )
                      .join('')}
                  </div>
                </div>
                <div style="font-size:11.5px;color:#0369a1;line-height:1.5">
                  选「无」= 地铁+市域（或市域+地铁）；选票价 = 地铁+市域+地铁。市域段不用次卡，但自动计入满 90 元 9 折。
                </div>
              </div>
              <div class="cp-ctrl-row" id="cp-pertrips-row">
                <span class="cp-label">每日</span>
                <div class="seg-group" id="cp-pertrips-switch">
                  <button type="button" class="seg-btn ${state.perDayTrips === 1 ? 'active' : ''}" data-ptrips="1">1单程</button>
                  <button type="button" class="seg-btn ${state.perDayTrips === 2 ? 'active' : ''}" data-ptrips="2">2往返</button>
                  <button type="button" class="seg-btn ${state.perDayTrips === 3 ? 'active' : ''}" data-ptrips="3">3早中晚</button>
                </div>
              </div>
              <div class="cp-ctrl-row cp-return-row" id="cp-return-row">
                <label class="cp-label" for="cp-return-input">返程票价</label>
                <div class="cp-return-ctrl">
                  <button type="button" class="quick-pill ${state.returnNew === 0 ? 'active' : ''}" id="cp-return-same">同去程</button>
                  <div class="cp-stepper">
                    <button type="button" class="icon-btn" id="cp-return-minus" title="返程票价减 1 元">−</button>
                    <div class="cp-stepper-in-wrap">
                      <span class="cp-stepper-yen">¥</span>
                      <input type="number" id="cp-return-input" min="3" max="15" step="1" value="${state.returnNew > 0 ? state.returnNew : state.primaryNew}" class="cp-num-in cp-num-sm cp-stepper-in" aria-label="返程单程票价" />
                    </div>
                    <button type="button" class="icon-btn" id="cp-return-plus" title="返程票价加 1 元">+</button>
                  </div>
                </div>
              </div>
              <div class="cp-ctrl-row cp-return-row" id="cp-third-row" ${state.perDayTrips === 3 ? '' : 'hidden'}>
                <label class="cp-label" for="cp-third-input">第 3 趟</label>
                <div class="cp-return-ctrl">
                  <button type="button" class="quick-pill ${state.thirdNew === 0 ? 'active' : ''}" id="cp-third-same">同去程</button>
                  <div class="cp-stepper">
                    <button type="button" class="icon-btn" id="cp-third-minus" title="第 3 趟票价减 1 元">−</button>
                    <div class="cp-stepper-in-wrap">
                      <span class="cp-stepper-yen">¥</span>
                      <input type="number" id="cp-third-input" min="3" max="15" step="1" value="${state.thirdNew > 0 ? state.thirdNew : state.primaryNew}" class="cp-num-in cp-num-sm cp-stepper-in" aria-label="第 3 趟单程票价" />
                    </div>
                    <button type="button" class="icon-btn" id="cp-third-plus" title="第 3 趟票价加 1 元">+</button>
                  </div>
                </div>
              </div>
              <div class="cp-ctrl-row" style="flex-direction:column;align-items:stretch;gap:6px">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                  <label class="cp-label" for="cp-extra-slider">额外出行</label>
                  <div style="display:inline-flex;align-items:center;gap:6px">
                    <button type="button" class="icon-btn" id="cp-extra-minus" title="减少额外出行">−</button>
                    <b id="cp-extra-lbl" style="font-size:13px;color:#0f172a;white-space:nowrap">0 次</b>
                    <button type="button" class="icon-btn" id="cp-extra-plus" title="增加额外出行">+</button>
                  </div>
                </div>
                <input type="range" id="cp-extra-slider" min="0" max="30" step="1" value="${state.extraTrips}" style="width:100%;accent-color:#c83e2b" />
                <div style="font-size:11.5px;color:#64748b;line-height:1.4">
                  按本周期（起算日 + 30 天）内休息日/空闲日依次摊入测算，跨月自然归入对应月份
                </div>
              </div>
              <div class="cp-ctrl-row" id="cp-extra-fare-row" hidden>
                <span class="cp-label">额外出行单程均价：</span>
                <div class="quick-fare-group" id="cp-extra-fare-group">
                  ${EXTRA_FARE_CHOICES.map(
                    (f) => `<button type="button" class="quick-fare-chip ${f === state.extraNew ? 'active' : ''}" data-efare="${f}">¥${f}</button>`
                  ).join('')}
                </div>
              </div>
              <div class="cp-ctrl-row">
                <label class="cp-label" for="cp-prior-spent">本月已刷 ¥</label>
                <input type="number" id="cp-prior-spent" min="0" max="300" value="${state.priorMonthSpent}" class="cp-num-in" />
                <span class="cp-adv-hint">月中开算填，用于算距满 90 元 9 折还差多少</span>
              </div>
              <div class="cp-ctrl-row">
                <label class="cp-label" for="cp-end-date">截止日期</label>
                <input type="date" id="cp-end-date" min="2026-12-01" max="2027-12-31" value="${state.endDateStr}" class="cp-date-sm" />
                <button type="button" class="quick-pill" id="cp-end-clear" hidden>恢复长期</button>
                <span class="cp-adv-hint">默认长期滚动；放假/离职/出差可设截止日</span>
                <span id="cp-end-clamp-tip" class="cp-clamp-tip" hidden></span>
              </div>
            </div>
          </details>
        </div>
      </div>

      <!-- 区域 2：最优买票裁决面板（H5 下自动紧跟在控件下方） -->
      <div class="cp-right" id="cp-verdict"></div>

      <!-- 区域 3：可翻页多期日历（H5 下位于结论下方，供精细微调） -->
      <div class="cp-cal-area">
        <div class="cp-cal-head">
          <div id="cp-cal-summary" class="cp-cal-summary"></div>
          <div class="cp-cal-pager">
            <button type="button" class="icon-btn" id="cp-cal-prev" title="上一期">‹</button>
            <span id="cp-cal-page-lbl" class="cp-cal-page-lbl">第 1/4 期</span>
            <button type="button" class="icon-btn" id="cp-cal-next" title="下一期">›</button>
            <button type="button" class="quick-pill" id="cp-clear-overrides" hidden>恢复默认</button>
          </div>
        </div>

        <div class="cp-cal-legend">
          <span><i class="dot-work"></i>通勤日</span>
          <span><i class="dot-hol"></i>法定假日</span>
          <span><i class="dot-adj"></i>调休上班</span>
          <span><i class="dot-wknd"></i>周末休息</span>
          <span style="margin-left:auto;color:#64748b">支持翻页，点击日期标记请假/加班</span>
        </div>

        <div id="cp-calendar" class="cp-calendar"></div>
      </div>
    </div>

    <div class="cp-year-section">
      <div class="cp-year-head">
        <h3>2026.12 – 2027.12 全年每月购票策略速查</h3>
        <span>点击任意月份，直接切到该月首个工作日展开精算</span>
      </div>
      <div id="cp-year-grid" class="cp-year-grid"></div>
    </div>

    <div class="cp-mobile-sticky" id="cp-mobile-sticky-bar" hidden>
      <div class="cp-ms-info">
        <div class="cp-ms-title" id="cp-sticky-title"></div>
        <div class="cp-ms-sub" id="cp-sticky-sub"></div>
      </div>
      <div class="cp-ms-actions">
        <button type="button" class="cp-ms-share-btn" id="cp-sticky-share">📤 分享</button>
        <button type="button" class="cp-ms-btn" id="cp-sticky-goto">看方案 ↓</button>
      </div>
    </div>
  `;

  const startInput = mountEl.querySelector('#cp-start-date');
  const extraSlider = mountEl.querySelector('#cp-extra-slider');
  const extraFareRow = mountEl.querySelector('#cp-extra-fare-row');
  const priorInput = mountEl.querySelector('#cp-prior-spent');
  const clearOvBtn = mountEl.querySelector('#cp-clear-overrides');
  const lookupToggle = mountEl.querySelector('#cp-lookup-toggle');
  const lookupDrawer = mountEl.querySelector('#cp-lookup-drawer');
  const boundBadge = mountEl.querySelector('#cp-bound-route-badge');
  const gotoMapMini = mountEl.querySelector('#cp-goto-map-mini');

  // 抽屉内站点联想
  const cpInO = mountEl.querySelector('#cp-in-origin');
  const cpInD = mountEl.querySelector('#cp-in-dest');
  const cpDropO = mountEl.querySelector('#cp-drop-origin');
  const cpDropD = mountEl.querySelector('#cp-drop-dest');

  function searchStations(q) {
    const key = q.trim().toLowerCase();
    if (!key) return HOT_STATIONS.map((n) => stationByName.get(n)).filter(Boolean);
    const exact = [], prefix = [], fuzzy = [];
    for (const s of data.stations) {
      const nl = s.n.toLowerCase();
      if (nl === key) exact.push(s);
      else if (nl.startsWith(key) || s.ini.startsWith(key) || s.py.startsWith(key)) prefix.push(s);
      else if (nl.includes(key) || s.ini.includes(key) || s.py.includes(key)) fuzzy.push(s);
    }
    return [...exact, ...prefix, ...fuzzy].slice(0, 12);
  }

  function renderDrop(dropEl, list, onPick) {
    if (!list.length) {
      dropEl.innerHTML = `<div class="st-option"><span style="color:#64748b">未找到匹配站点</span></div>`;
      dropEl.hidden = false;
      return;
    }
    dropEl.innerHTML = list
      .map((s) => {
        const seen = new Set();
        const pills = [];
        for (const lid of s.lines) {
          const L = data.lines[lid];
          if (seen.has(L.name)) continue;
          seen.add(L.name);
          pills.push(`<span class="line-pill" style="background:${L.color}">${L.name.replace('号线', '')}</span>`);
        }
        return `<div class="st-option" data-sid="${s.id}"><span class="st-option-name">${s.n}</span><span class="line-pills">${pills.join('')}</span></div>`;
      })
      .join('');
    dropEl.hidden = false;
    dropEl.querySelectorAll('.st-option[data-sid]').forEach((row) => {
      row.addEventListener('mousedown', (e) => {
        e.preventDefault();
        dropEl.hidden = true;
        onPick(Number(row.dataset.sid));
      });
    });
  }

  function bindDrawerInput(inEl, dropEl, isOrigin) {
    const pick = (sid) => {
      if (isOrigin) {
        state.drawerOriginId = sid;
        cpInO.value = data.stations[sid].n;
        if (!cpInD.value.trim()) {
          setTimeout(() => cpInD.focus(), 20);
        }
      } else {
        state.drawerDestId = sid;
        cpInD.value = data.stations[sid].n;
      }
      if (state.drawerOriginId !== null && state.drawerDestId !== null && state.drawerOriginId !== state.drawerDestId) {
        if (onSelectRoute) onSelectRoute(state.drawerOriginId, state.drawerDestId);
        lookupDrawer.hidden = true;
      }
    };
    createDropdownNav(inEl, dropEl, {
      getList: () => searchStations(inEl.value),
      onRender: renderDrop,
      onPick: pick,
    });
  }

  bindDrawerInput(cpInO, cpDropO, true);
  bindDrawerInput(cpInD, cpDropD, false);

  lookupToggle.addEventListener('click', () => {
    lookupDrawer.hidden = !lookupDrawer.hidden;
    lookupToggle.textContent = lookupDrawer.hidden
      ? (state.boundRouteText ? '📍 改起止站 ▾' : '📍 不知道票价？查起止站 ▾')
      : '收起查站 ▴';
  });

  mountEl.querySelector('#cp-mini-swap').addEventListener('click', () => {
    [state.drawerOriginId, state.drawerDestId] = [state.drawerDestId, state.drawerOriginId];
    cpInO.value = state.drawerOriginId !== null ? data.stations[state.drawerOriginId].n : '';
    cpInD.value = state.drawerDestId !== null ? data.stations[state.drawerDestId].n : '';
    if (state.drawerOriginId !== null && state.drawerDestId !== null && onSelectRoute) {
      onSelectRoute(state.drawerOriginId, state.drawerDestId);
    }
  });

  mountEl.querySelectorAll('.cp-lookup-presets button[data-dpreset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = DRAWER_PRESETS[Number(btn.dataset.dpreset)];
      const o = stationByName.get(p.o);
      const d = stationByName.get(p.d);
      if (o && d && onSelectRoute) {
        onSelectRoute(o.id, d.id);
        lookupDrawer.hidden = true;
      }
    });
  });

  if (gotoMapMini && onJumpToMap) {
    gotoMapMini.addEventListener('click', onJumpToMap);
  }

  // 跨周期排程结果缓存：参数没变就不重算（一次滚动 DP 约 30~200ms，别在每次重绘里白跑）
  const multiCache = { key: '', val: null };
  let dpWorker = null;
  let workerDisabled = typeof Worker === 'undefined';
  let workerReqId = 0;
  let workerPendingKey = '';
  let workerPendingParams = null;

  function ensureDpWorker() {
    if (workerDisabled) return null;
    if (dpWorker) return dpWorker;
    try {
      dpWorker = new Worker(new URL('../workers/multiCycleWorker.js', import.meta.url), { type: 'module' });
      dpWorker.onmessage = (e) => {
        const { reqId, ok, result } = e.data || {};
        if (reqId !== workerReqId) return;
        if (ok && result) {
          multiCache.key = workerPendingKey;
          multiCache.val = result;
          workerPendingKey = '';
          workerPendingParams = null;
          render();
        } else if (workerPendingParams) {
          workerDisabled = true;
          try {
            multiCache.key = workerPendingKey;
            multiCache.val = planMultiCycle(workerPendingParams);
          } catch {
            multiCache.val = null;
          }
          workerPendingKey = '';
          workerPendingParams = null;
          render();
        }
      };
      dpWorker.onerror = () => {
        workerDisabled = true;
        dpWorker = null;
        if (workerPendingParams) {
          try {
            multiCache.key = workerPendingKey;
            multiCache.val = planMultiCycle(workerPendingParams);
          } catch {
            multiCache.val = null;
          }
          workerPendingKey = '';
          workerPendingParams = null;
          render();
        }
      };
      return dpWorker;
    } catch {
      workerDisabled = true;
      return null;
    }
  }

  function getActiveCustomSched() {
    if (state.scheduleMode !== 'custom') return null;
    return {
      ...state.customSched,
      skipHolidays: state.holidayMode !== 'none',
      anchorDate: state.startDateStr,
    };
  }

  function getMaxCalPages() {
    const startDt = parseLocalDate(state.startDateStr || '2026-12-01');
    const maxDt = parseLocalDate('2027-12-31');
    const totalDays = Math.max(1, Math.round((maxDt - startDt) / 86400000) + 1);
    return Math.max(1, Math.ceil(totalDays / state.windowDays));
  }

  function buildAdjustedDays() {
    return buildCycleCalendar({
      startDateStr: state.startDateStr,
      windowDays: state.windowDays,
      scheduleMode: state.scheduleMode,
      customSched: getActiveCustomSched(),
      holidayMode: state.holidayMode,
      customOverrides: state.customOverrides,
    });
  }

  function render() {
    // 若去程改成了与返程相同的票价，自动归位为「与去程相同」
    if (state.returnNew > 0 && state.returnNew === state.primaryNew) {
      state.returnNew = 0;
    }
    // 每日通勤趟数（1趟 / 2趟 / 3趟）& 返程/第3趟单程票价
    const activePerDayTrips = state.transferMode === 'suburban' ? 2 : state.perDayTrips;
    // 市域机场线模式下返程固定同去程；1趟模式下无返程
    const retNew = state.transferMode === 'suburban' || activePerDayTrips < 2 ? 0 : state.returnNew;
    const retOld = retNew > 0 ? inferOldFare(retNew) : 0;
    const retRow = mountEl.querySelector('#cp-return-row');
    if (retRow) retRow.hidden = state.transferMode === 'suburban' || activePerDayTrips < 2;
    const retSameBtn = mountEl.querySelector('#cp-return-same');
    if (retSameBtn) retSameBtn.classList.toggle('active', state.returnNew === 0);
    const retInput = mountEl.querySelector('#cp-return-input');
    if (retInput && document.activeElement !== retInput) {
      retInput.value = String(state.returnNew > 0 ? state.returnNew : state.primaryNew);
    }
    const retMinus = mountEl.querySelector('#cp-return-minus');
    const retPlus = mountEl.querySelector('#cp-return-plus');
    const effRet = state.returnNew > 0 ? state.returnNew : state.primaryNew;
    if (retMinus) retMinus.disabled = effRet <= 3;
    if (retPlus) retPlus.disabled = effRet >= 15;

    // 每日通勤趟数（1趟 / 2趟 / 3趟）同步 UI
    const perTripsRow = mountEl.querySelector('#cp-pertrips-row');
    if (perTripsRow) perTripsRow.hidden = state.transferMode === 'suburban';
    mountEl.querySelectorAll('#cp-pertrips-switch .seg-btn').forEach((b) =>
      b.classList.toggle('active', Number(b.dataset.ptrips) === activePerDayTrips)
    );
    if (state.thirdNew > 0 && state.thirdNew === state.primaryNew) {
      state.thirdNew = 0;
    }
    const activeThirdNew = activePerDayTrips >= 3 ? state.thirdNew : 0;
    const thirdRow = mountEl.querySelector('#cp-third-row');
    if (thirdRow) thirdRow.hidden = state.transferMode === 'suburban' || activePerDayTrips < 3;
    const thirdSameBtn = mountEl.querySelector('#cp-third-same');
    if (thirdSameBtn) thirdSameBtn.classList.toggle('active', state.thirdNew === 0);
    const thirdInput = mountEl.querySelector('#cp-third-input');
    if (thirdInput && document.activeElement !== thirdInput) {
      thirdInput.value = String(state.thirdNew > 0 ? state.thirdNew : state.primaryNew);
    }
    const thirdMinus = mountEl.querySelector('#cp-third-minus');
    const thirdPlus = mountEl.querySelector('#cp-third-plus');
    const effThird = state.thirdNew > 0 ? state.thirdNew : state.primaryNew;
    if (thirdMinus) thirdMinus.disabled = effThird <= 3;
    if (thirdPlus) thirdPlus.disabled = effThird >= 15;

    const extraMinus = mountEl.querySelector('#cp-extra-minus');
    const extraPlus = mountEl.querySelector('#cp-extra-plus');
    if (extraMinus) extraMinus.disabled = state.extraTrips <= 0;
    if (extraPlus) extraPlus.disabled = state.extraTrips >= 30;
    if (extraSlider && Number(extraSlider.value) !== state.extraTrips) {
      extraSlider.value = String(state.extraTrips);
    }
    mountEl.querySelector('#cp-fare-vals').textContent = `旧 ¥${state.primaryOld} → 新 ¥${state.primaryNew}`;
    mountEl.querySelector('#cp-route-desc').textContent = `当前测算基于：${state.routeLabel}`;
    mountEl.querySelector('#cp-extra-lbl').textContent =
      state.extraTrips > 0 ? `${state.extraTrips} 次（按 ¥${state.extraNew}/次）` : '0 次';
    extraFareRow.hidden = state.extraTrips === 0;
    startInput.value = state.startDateStr;
    clearOvBtn.hidden = state.customOverrides.size === 0;

    mountEl.querySelectorAll('#cp-sched-switch .seg-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.sched === state.scheduleMode)
    );
    const noAdjChip = mountEl.querySelector('#cp-noadj-chip');
    if (noAdjChip) {
      const isRot = state.scheduleMode === 'custom' && state.customSched.kind === 'rotation';
      const isNoAdj = state.holidayMode === 'noAdjust';
      noAdjChip.classList.toggle('active', isNoAdj);
      noAdjChip.setAttribute('aria-pressed', String(isNoAdj));
      noAdjChip.hidden = isRot;
    }
    mountEl.querySelectorAll('#cp-extra-fare-group .quick-fare-chip').forEach((b) =>
      b.classList.toggle('active', Number(b.dataset.efare) === state.extraNew)
    );
    if (priorInput && document.activeElement !== priorInput) {
      priorInput.value = String(state.priorMonthSpent);
    }

    // 同步自定义排班面板 & 更多微调徽章
    const csBox = mountEl.querySelector('#cp-custom-sched-box');
    if (csBox) {
      csBox.hidden = state.scheduleMode !== 'custom';
      const isRot = state.customSched.kind === 'rotation';
      mountEl.querySelectorAll('#cp-cs-kind .seg-btn').forEach((b) =>
        b.classList.toggle('active', b.dataset.cskind === state.customSched.kind)
      );
      mountEl.querySelector('#cp-cs-wd-pane').hidden = isRot;
      mountEl.querySelector('#cp-cs-presets-wd').hidden = isRot;
      mountEl.querySelector('#cp-cs-rot-pane').hidden = !isRot;
      mountEl.querySelector('#cp-cs-presets-rot').hidden = !isRot;
      mountEl.querySelectorAll('#cp-cs-wd-pane .cp-wd-pill').forEach((b) =>
        b.classList.toggle('active', state.customSched.weekdays.includes(Number(b.dataset.wd)))
      );
      const rotW = mountEl.querySelector('#cp-rot-work');
      const rotR = mountEl.querySelector('#cp-rot-rest');
      if (rotW && document.activeElement !== rotW) rotW.value = String(state.customSched.workDays);
      if (rotR && document.activeElement !== rotR) rotR.value = String(state.customSched.restDays);
    }

    let startClampedMsg = '';
    if (!state.startDateStr || state.startDateStr < '2026-12-01') {
      state.startDateStr = '2026-12-01';
      startClampedMsg = '新票价 2026-12-01 起生效，已自动对齐至 2026-12-01';
    } else if (state.startDateStr > '2027-12-31') {
      state.startDateStr = '2027-12-31';
      startClampedMsg = '暂支持至 2027-12-31，已自动对齐';
    }
    if (startInput && startInput.value !== state.startDateStr) {
      startInput.value = state.startDateStr;
    }
    const startClampTip = mountEl.querySelector('#cp-start-clamp-tip');
    if (startClampTip) {
      startClampTip.textContent = startClampedMsg;
      startClampTip.hidden = !startClampedMsg;
    }

    const cap400 = addDays(state.startDateStr, 399);
    const maxEnd = cap400 < '2027-12-31' ? cap400 : '2027-12-31';
    if (state.endDateStr && state.endDateStr < state.startDateStr) {
      state.endDateStr = state.startDateStr;
      endClampedMsg = '';
    }
    if (state.endDateStr && state.endDateStr > maxEnd) {
      state.endDateStr = maxEnd;
      endClampedMsg = `单次最多精算 400 天，已自动截齐至 ${maxEnd}`;
    }
    const endInput = mountEl.querySelector('#cp-end-date');
    const endClear = mountEl.querySelector('#cp-end-clear');
    const endClampTip = mountEl.querySelector('#cp-end-clamp-tip');
    if (endInput) {
      endInput.min = state.startDateStr;
      endInput.max = maxEnd;
      endInput.value = state.endDateStr;
    }
    if (endClear) endClear.hidden = !state.endDateStr;
    if (endClampTip) {
      endClampTip.textContent = endClampedMsg;
      endClampTip.hidden = !endClampedMsg;
    }

    mountEl.querySelectorAll('#cp-transfer-switch .seg-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.tmode === state.transferMode)
    );
    const subIn = mountEl.querySelector('#cp-suburban-fare');
    if (subIn && document.activeElement !== subIn) subIn.value = String(state.suburbanFare);
    mountEl.querySelectorAll('#cp-suburban-chips [data-sfare]').forEach((b) =>
      b.classList.toggle('active', Number(b.dataset.sfare) === state.suburbanFare)
    );
    mountEl.querySelectorAll('#cp-metro2-chips [data-m2fare]').forEach((b) =>
      b.classList.toggle('active', Number(b.dataset.m2fare) === state.metroLeg2Fare)
    );
    const busHint = mountEl.querySelector('#cp-bus-hint');
    const subBox = mountEl.querySelector('#cp-suburban-box');
    if (busHint) busHint.hidden = state.transferMode !== 'bus';
    if (subBox) subBox.hidden = state.transferMode !== 'suburban';

    renderProfilesBar();

    const advBadge = mountEl.querySelector('#cp-adv-badge');
    if (advBadge) {
      const tags = [];
      if (activePerDayTrips === 1) {
        tags.push('每日1趟');
      } else if (activePerDayTrips === 3) {
        tags.push(activeThirdNew > 0 ? `每日3趟(第3趟¥${activeThirdNew})` : '每日3趟');
      }
      if (state.extraTrips > 0) tags.push(`额外${state.extraTrips}次`);
      if (retNew > 0 && retNew !== state.primaryNew) tags.push(`去¥${state.primaryNew}/返¥${retNew}`);
      if (state.priorMonthSpent > 0) tags.push(`已刷¥${state.priorMonthSpent}`);
      if (state.endDateStr) tags.push(`至${state.endDateStr.slice(5).replace('-', '/')}`);
      if (state.transferMode === 'bus') tags.push('+公交¥2');
      if (state.transferMode === 'suburban') {
        tags.push(`+市域¥${state.suburbanFare}${state.metroLeg2Fare > 0 ? `+地铁¥${state.metroLeg2Fare}` : ''}`);
      }
      advBadge.textContent = tags.length ? `已设：${tags.join(' · ')}` : '';
      advBadge.hidden = tags.length === 0;
    }

    if (state.boundRouteText) {
      boundBadge.textContent = state.boundRouteText;
      boundBadge.hidden = false;
      gotoMapMini.hidden = false;
      if (lookupDrawer.hidden) lookupToggle.textContent = '📍 改起止站 ▾';
    } else {
      boundBadge.hidden = true;
      gotoMapMini.hidden = true;
      if (lookupDrawer.hidden) lookupToggle.textContent = '📍 不知道票价？查起止站 ▾';
    }

    mountEl.querySelectorAll('#cp-fare-grid .cp-fare-btn').forEach((b) => {
      if (b.dataset.fare) {
        b.classList.toggle('active', Number(b.dataset.fare) === state.primaryNew);
      }
    });

    const moreToggle = mountEl.querySelector('#cp-btn-more-fares');
    if (moreToggle) {
      const isLong = LONG_FARE_CHOICES.includes(state.primaryNew);
      moreToggle.classList.toggle('active', isLong);
      moreToggle.textContent = isLong ? `¥${state.primaryNew}` : '12+ ▾';
    }

    mountEl.querySelectorAll('#cp-long-fare-drawer .cp-fare-btn').forEach((b) => {
      if (b.dataset.fare) {
        b.classList.toggle('active', Number(b.dataset.fare) === state.primaryNew);
      }
    });

    mountEl.querySelectorAll('.cp-scene-pills .quick-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.scene === state.startDateStr);
    });

    const days = buildAdjustedDays();
    const extraOld = inferOldFare(state.extraNew);

    const evalRes = evaluateCycle({
      days,
      primaryOld: state.primaryOld,
      primaryNew: state.primaryNew,
      returnOld: retOld,
      returnNew: retNew,
      perDayTrips: activePerDayTrips,
      thirdNew: activeThirdNew,
      extraTrips: state.extraTrips,
      extraOld,
      extraNew: state.extraNew,
      priorMonthSpent: state.priorMonthSpent,
    });

    const optStart = findOptimalStartDate({
      startDateStr: state.startDateStr,
      windowDays: state.windowDays,
      scheduleMode: state.scheduleMode,
      customSched: getActiveCustomSched(),
      holidayMode: state.holidayMode,
      primaryOld: state.primaryOld,
      primaryNew: state.primaryNew,
      returnOld: retOld,
      returnNew: retNew,
      perDayTrips: activePerDayTrips,
      thirdNew: activeThirdNew,
    });

    if (onResultUpdate) onResultUpdate(evalRes, state);
    if (onStateChange) onStateChange(state);

    const rangeBadge = mountEl.querySelector('#cp-date-range-badge');
    if (rangeBadge) {
      const crossYear = evalRes.endDate.slice(0, 4) !== state.startDateStr.slice(0, 4);
      const em = crossYear
        ? evalRes.endDate.replace(/-/g, '/')
        : evalRes.endDate.slice(5).replace('-', '/');
      rangeBadge.innerHTML = `有效至 <b>${em}</b> · <b>${evalRes.commuteDaysCount}</b>天班`;
    }

    const maxCalPages = getMaxCalPages();
    if (calPage >= maxCalPages) calPage = maxCalPages - 1;
    if (calPage < 0) calPage = 0;
    const viewStart = addDays(state.startDateStr, calPage * state.windowDays);
    const viewSpan = Math.min(
      state.windowDays,
      Math.max(1, Math.round((parseLocalDate('2027-12-31') - parseLocalDate(viewStart)) / 86400000) + 1)
    );
    const viewDays = calPage === 0 && viewSpan === state.windowDays
      ? days
      : buildCycleCalendar({
          startDateStr: viewStart,
          windowDays: viewSpan,
          scheduleMode: state.scheduleMode,
          customSched: getActiveCustomSched(),
          holidayMode: state.holidayMode,
          customOverrides: state.customOverrides,
        });
    const viewCommuteDays = viewDays.filter((d) => d.isCommute).length;
    const calPrevBtn = mountEl.querySelector('#cp-cal-prev');
    const calNextBtn = mountEl.querySelector('#cp-cal-next');
    const calPageLbl = mountEl.querySelector('#cp-cal-page-lbl');
    if (calPrevBtn) calPrevBtn.disabled = calPage <= 0;
    if (calNextBtn) calNextBtn.disabled = calPage >= maxCalPages - 1;
    if (calPageLbl) calPageLbl.textContent = `第 ${calPage + 1}/${maxCalPages} 期`;

    mountEl.querySelector('#cp-cal-summary').innerHTML = `
      <b>${viewDays[0]?.dateStr || evalRes.startDate}</b> 至 <b>${viewDays[viewDays.length - 1]?.dateStr || evalRes.endDate}</b>：
      共 <b style="color:#0f8a5f">${viewCommuteDays} 个通勤日</b>（${viewCommuteDays * activePerDayTrips} 次）${
      calPage === 0 && state.extraTrips > 0 ? ` + ${state.extraTrips} 次额外 = <b>${evalRes.totalTrips} 次</b>` : ''
    }${state.customOverrides.size > 0 ? ` · <span style="color:#0369a1">已手动调整 ${state.customOverrides.size} 天</span>` : ''}
    `;

    const calEl = mountEl.querySelector('#cp-calendar');
    calEl.innerHTML = viewDays
      .map((d, idx) => {
        const showMonthTag = idx === 0 || d.dayOfMonth === 1;
        const clsList = ['cp-day'];
        if (d.isCommute) {
          clsList.push(d.dayType === 'adjust' ? 'is-adjust' : 'is-work');
        } else if (d.dayType === 'holiday') {
          clsList.push('is-holiday');
        } else {
          clsList.push('is-off');
        }
        if (d.overridden) clsList.push('is-overridden');

        const tag = d.overridden && !d.isCommute
          ? '请假*'
          : d.overridden && d.isCommute
            ? '加班*'
            : d.holidayName
              ? d.holidayName.slice(0, 4)
              : d.isCommute
                ? '通勤'
                : '休';

        return `
          <button type="button" class="${clsList.join(' ')}" data-date="${d.dateStr}" title="${d.dateStr} 周${
          WEEKDAY_NAMES[d.weekday]
        }（点击切换坐/不坐地铁）">
            <div class="cp-day-top">
              <span class="cp-day-num">${showMonthTag ? `${d.monthNum}/` : ''}${d.dayOfMonth}</span>
              <span class="cp-day-wd">周${WEEKDAY_NAMES[d.weekday]}</span>
            </div>
            <div class="cp-day-tag">${tag}</div>
          </button>
        `;
      })
      .join('');

    calEl.querySelectorAll('.cp-day').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ds = btn.dataset.date;
        const dayObj = viewDays.find((x) => x.dateStr === ds);
        if (!dayObj) return;
        const nextVal = !dayObj.isCommute;
        if (nextVal === dayObj.defaultCommute) state.customOverrides.delete(ds);
        else state.customOverrides.set(ds, nextVal);
        render();
      });
    });

    const deltaOld = evalRes.deltaVsOldActual;
    const verdictEl = mountEl.querySelector('#cp-verdict');

    const holLabel = optStart ? (optStart.holidaysSkipped.join('、') || '假期') : '';
    const optHtml = optStart
      ? `
        <div class="notice-box green" style="margin-top:0;margin-bottom:12px">
          <strong>💡 省钱提醒：避开「${holLabel}」再开计次票，多用 ${optStart.gain} 天上班</strong><br/>
          现在（${evalRes.startDate}）开卡，有效期会白白耗在「${holLabel}」放假里（这期只上 <b>${evalRes.commuteDaysCount} 天班</b>）。建议节前这 <b>${optStart.preGapWorkDays} 天</b>先普通刷码，等 <b>${optStart.candStart}</b> 复工当天再开计次票，同一张票能多坐 <b>${optStart.gain} 天班</b>（共 <b>${optStart.workDays} 天</b>），单次更划算。
          <div>
            <button type="button" class="notice-action" id="cp-apply-opt" data-date="${optStart.candStart}">
              改到 ${optStart.candStart} 开卡试试
            </button>
          </div>
        </div>
      `
      : '';

    const crossMonthHtml =
      evalRes.monthBreakdown.length > 1
        ? `<div class="cp-cross-note">跨月刷码提醒：本周期跨越 ${evalRes.monthBreakdown
            .map((m) => `${Number(m.monthKey.slice(5))}月(${m.trips}次·¥${m.payg})`)
            .join(' + ')}，满 90 元门槛在次月 1 日会清零重算。</div>`
        : '';

    // 跨周期排程：默认算穿未来 12 个月；若用户填了截止日，则精准算到截止日
    let multiHtml = '';
    const activeCustomSched = getActiveCustomSched();
    const activeBusFare = state.transferMode === 'bus' ? 2 : 0;
    const activeSuburbanFare = state.transferMode === 'suburban' ? state.suburbanFare : 0;
    const activeMetroLeg2Fare = state.transferMode === 'suburban' ? state.metroLeg2Fare : 0;
    try {
      const ovSig = [...state.customOverrides.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([d, v]) => `${d}:${v ? 1 : 0}`)
        .join(',');
      const mKey = [
        state.startDateStr,
        state.endDateStr,
        state.scheduleMode,
        state.holidayMode,
        JSON.stringify(activeCustomSched),
        state.primaryNew,
        retNew,
        activePerDayTrips,
        activeThirdNew,
        state.extraTrips,
        state.extraNew,
        state.priorMonthSpent,
        activeBusFare,
        activeSuburbanFare,
        activeMetroLeg2Fare,
        ovSig,
      ].join('|');
      if (multiCache.key !== mKey) {
        const dpParams = {
          startDateStr: state.startDateStr,
          endDateStr: state.endDateStr,
          scheduleMode: state.scheduleMode,
          customSched: activeCustomSched,
          holidayMode: state.holidayMode,
          windowDays: state.windowDays,
          cycles: 12,
          primaryNew: state.primaryNew,
          returnNew: retNew,
          thirdNew: activeThirdNew,
          extraTrips: state.extraTrips,
          extraNew: state.extraNew,
          perDayTrips: activePerDayTrips,
          priorMonthSpent: state.priorMonthSpent,
          busFare: activeBusFare,
          suburbanFare: activeSuburbanFare,
          metroLeg2Fare: activeMetroLeg2Fare,
          overrides: new Map(state.customOverrides),
        };
        const w = multiCache.val ? ensureDpWorker() : null;
        if (w) {
          if (workerPendingKey !== mKey) {
            workerPendingKey = mKey;
            workerPendingParams = dpParams;
            const reqId = ++workerReqId;
            const { overrides: _ovMap, ...serializableParams } = dpParams;
            serializableParams.overrideEntries = [...state.customOverrides.entries()];
            w.postMessage({
              reqId,
              params: serializableParams,
              calendarOverrides: {
                extraHolidays: { ...HOLIDAYS_2026, ...HOLIDAYS_2027 },
                extraAdjustWorkdays: { ...ADJUST_WORKDAYS_2026, ...ADJUST_WORKDAYS_2027 },
              },
            });
          }
        } else {
          multiCache.key = mKey;
          multiCache.val = planMultiCycle(dpParams);
        }
      }
    } catch (err) {
      multiCache.val = null;
    }
    const multi = multiCache.val;
    const showYear = Boolean(multi && multi.startDate.slice(0, 4) !== multi.endDate.slice(0, 4));
    const fmtDate = (s) => (!s ? '' : showYear ? s.slice(2).replace(/-/g, '/') : s.slice(5).replace('-', '/'));
    const hasCustomEnd = Boolean(multi && multi.hasCustomEnd);
    const hasTransfer = state.transferMode !== 'none';
    const isSuburban = state.transferMode === 'suburban';
    const unitLabel = isSuburban ? '单程' : '趟';
    const unitCount = multi ? (isSuburban ? multi.oneWayTrips : multi.trips) : 0;
    const unitCostYuan = multi ? (((isSuburban ? multi.costPerOneWay : multi.costPerTrip) || 0) / 100).toFixed(2) : '0.00';

    const displayHorizonDays = 124; // 当月 + 未来 3 个月（4 个月）
    const displayEndDate = hasCustomEnd && multi ? multi.endDate : addDays(state.startDateStr, displayHorizonDays - 1);
    const allBuys = multi && multi.buys ? multi.buys : [];
    const nearBuys = allBuys.filter((b) => b.dateStr <= displayEndDate);
    const canExpand = !hasCustomEnd && allBuys.length > nearBuys.length;
    const shownBuys = canExpand && !multiExpanded ? nearBuys : allBuys;
    const hiddenCount = canExpand ? allBuys.length - nearBuys.length : 0;
    const visibleBuys = allBuys;
    const saveCashTotal = multi ? Math.round(((multi.cashAllCost - multi.cost) / 100) * 10) / 10 : 0;

    const transferSummaryHtml = (() => {
      if (!multi || !hasTransfer) return '';
      if (state.transferMode === 'bus') {
        return `<div class="cp-transfer-summary">🚌 已含 ¥2 公交接驳：共 ${multi.busTrips} 趟公交实付 <b>¥${(multi.busCost / 100).toFixed(1).replace(/\.0$/, '')}</b>（去程公交→地铁减在地铁段、返程减在公交段；刷次卡不享 1 元优惠已计入总成本）</div>`;
      }
      return `<div class="cp-transfer-summary">🚆 已含市域机场线（¥${state.suburbanFare}${
        state.metroLeg2Fare > 0 ? ` + 另一端地铁 ¥${state.metroLeg2Fare}` : ''
      }）：市域段 ${multi.suburbanTrips} 趟自动累计满 90 打 9 折（实付 <b>¥${(multi.suburbanCost / 100).toFixed(1).replace(/\.0$/, '')}</b>），常规地铁段自动择优刷次卡或蹭 9 折</div>`;
    })();

    if (multi && multi.trips > 0) {
      const b0 = visibleBuys[0];
      const b1 = visibleBuys[1];
      const isEarlyRenew = Boolean(!hasCustomEnd && multi.earlyRenewInFirstCycle && b0 && b1);
      const usedOutLabel = b0 ? (b0.usedOutStr ? fmtDate(b0.usedOutStr) : fmtDate(b0.validToStr)) : '';
      const earlyLeadHtml = isEarlyRenew
        ? `<div class="cp-multi-lead">🔥 提前续购提醒：首张 ${b0.n} 次卡 ${usedOutLabel} 用完后别刷高价散票，${fmtDate(b1.dateStr)} 直接续购 ${b1.n} 次卡更省</div>`
        : '';

      const lineHtml = shownBuys.length
        ? shownBuys
            .map((b, k) => {
              let tail = '';
              let statusCls = 'is-ok';
              if (b.usedOutStr) {
                tail = `${fmtDate(b.usedOutStr)} 用完`;
              } else if (hasCustomEnd && b.extendsPastEnd) {
                tail = `已刷 ${b.used} 次${b.leftover > 0 ? ` · 余 ${b.leftover} 次` : ''}`;
                statusCls = 'is-info';
              } else if (b.extendsPastEnd && b.spillUsed > 0) {
                tail = b.trueWaste === 0 ? `可继续刷完` : `约余 ${b.trueWaste} 次`;
                statusCls = b.trueWaste === 0 ? 'is-ok' : 'is-warn';
              } else {
                tail = b.leftover > 0 ? `余 ${b.leftover} 次作废` : '到期用完';
                statusCls = b.leftover > 0 ? 'is-warn' : 'is-ok';
              }
              const preTag =
                k === 0 && b.preCashCount > 0
                  ? `<span class="cp-gap-pill">先刷 ${b.preCashCount} 次码${b.preHolidays?.length ? ` · 避开${b.preHolidays.join('、')}` : ''}</span>`
                  : '';
              const gapTag =
                k > 0 && b.gapCashCount > 0
                  ? `<span class="cp-gap-pill">空档刷码 ${b.gapCashCount} 次${b.gapHolidays?.length ? ` · 避开${b.gapHolidays.join('、')}` : ''}</span>`
                  : '';
              return `
          <li class="cp-multi-step">
            <div class="cp-step-left">
              <span class="cp-step-num">${k + 1}</span>
              ${preTag}${gapTag}
              <span class="cp-step-date">${fmtDate(b.dateStr)}</span>
              <span class="cp-step-card">${b.n}次卡 ¥${b.price}</span>
              <span class="cp-step-valid">至 ${fmtDate(b.validToStr)}</span>
            </div>
            <span class="cp-step-status ${statusCls}">${tail}</span>
          </li>`;
            })
            .join('')
        : `<li class="cp-multi-step"><div class="cp-step-left">这组票价下，<b>${hasCustomEnd ? '全程刷码最省' : '未来 12 个月全程刷码最省'}</b>，买次卡反而更贵</div></li>`;

      const expiredWaste = allBuys
        .filter((b) => !b.usedOutStr && !(hasCustomEnd && b.extendsPastEnd) && !(b.extendsPastEnd && b.spillUsed > 0))
        .reduce((s, b) => s + (b.leftover || 0), 0);
      const wasteNote = expiredWaste > 0 ? ` · 余 ${expiredWaste} 次作废` : '';
      const timelineTitle = hasCustomEnd
        ? `📅 区间购票时间线（至 ${fmtDate(multi.endDate)}）`
        : '📅 未来 12 个月买卡节奏';
      const timelineRangeEnd = hasCustomEnd ? multi.endDate : multi.endDate;
      const noteText = hasCustomEnd
        ? `至 <b>${fmtDate(multi.endDate)}</b>（${unitCount} ${unitLabel}）共 <b>¥${(multi.cost / 100).toFixed(1).replace(/\.0$/, '')}</b> · 均价 ¥${unitCostYuan}/${unitLabel}${wasteNote}`
        : `12 个月 ${unitCount} ${unitLabel} · 均价 <b>¥${unitCostYuan}/${unitLabel}</b>${
            saveCashTotal > 0 ? ` · 省 <b>¥${saveCashTotal.toFixed(1).replace(/\.0$/, '')}</b>` : ' · 全程刷码最省'
          }（已扣法定假期${wasteNote}）`;
      const toggleBtnHtml = canExpand
        ? `<button type="button" class="cp-multi-toggle" id="cp-multi-toggle-btn" aria-expanded="${multiExpanded ? 'true' : 'false'}">${
            multiExpanded ? '收起，仅看近 4 个月 ▴' : `展开其余 ${hiddenCount} 期（查看完整 12 个月）▾`
          }</button>`
        : '';

      multiHtml = `
        <div class="cp-multi ${isEarlyRenew ? 'is-early-renew' : ''}" id="cp-multi-box">
          <div class="cp-multi-head">
            <span class="cp-multi-tag"><i class="cp-multi-bar"></i>${timelineTitle}</span>
            <span class="cp-multi-range">${fmtDate(multi.startDate)} – ${fmtDate(timelineRangeEnd)}</span>
          </div>
          ${earlyLeadHtml}
          ${transferSummaryHtml}
          <ol class="cp-multi-line">${lineHtml}</ol>
          ${toggleBtnHtml}
          <div class="cp-multi-note">${noteText}</div>
        </div>
      `;
    }

    const heroHtml = (() => {
      if (!multi || multi.trips === 0) {
        return `
      <div class="cp-verdict-hero">
        <div class="cp-v-top">
          <span class="cp-v-badge">🏆 暂无通勤行程</span>
          <span class="cp-v-period">${fmtDate(state.startDateStr)} 起</span>
        </div>
        <div class="cp-v-main">
          <span class="cp-v-name">所选区间内无通勤日</span>
          <span class="cp-v-cost">¥0</span>
        </div>
      </div>`;
      }

      if (hasCustomEnd) {
        const endCost = Math.round((multi.cost / 100) * 10) / 10;
        const endTitle = (() => {
          if (!multi.buys.length) return '全程刷码最省（满 90 打 9 折）';
          if (multi.buys.length === 1) {
            return `${multi.buys[0].n} 次计次票${multi.metroCashTrips > 0 ? ` + ${multi.metroCashTrips} 次散票` : ''}`;
          }
          if (multi.buys.length <= 3) {
            return `${multi.buys.map((b) => `${b.n}次`).join(' + ')}（用完续购）`;
          }
          const counts = new Map();
          for (const b of multi.buys) counts.set(b.n, (counts.get(b.n) || 0) + 1);
          const summary = [...counts.entries()]
            .sort((a, b) => b[0] - a[0])
            .map(([n, c]) => (c > 1 ? `${n}次×${c}` : `${n}次`))
            .join(' + ');
          return `${summary}（共 ${multi.buys.length} 张卡）`;
        })();
        return `
      <div class="cp-verdict-hero">
        <div class="cp-v-top">
          <span class="cp-v-badge">🏆 区间最优方案（至 ${fmtDate(multi.endDate)}）</span>
          <span class="cp-v-period">${fmtDate(multi.startDate)} – ${fmtDate(multi.endDate)} · ${multi.days} 天 / ${unitCount} ${unitLabel}</span>
        </div>
        <div class="cp-v-main">
          <span class="cp-v-name">${endTitle}</span>
          <span class="cp-v-cost">¥${endCost.toFixed(1).replace(/\.0$/, '')}</span>
        </div>
        <div class="cp-v-metrics">
          ${
            saveCashTotal > 0
              ? `<span class="cp-v-save-pill">比全刷码立省 ¥${saveCashTotal.toFixed(1).replace(/\.0$/, '')}</span>`
              : `<span class="cp-v-save-pill neutral">直接刷码即最省</span>`
          }
          <span class="cp-v-sub">折合 <b>¥${unitCostYuan}/${unitLabel}</b>（已含法定节假日）</span>
        </div>
      </div>`;
      }

      if (visibleBuys.length === 0) {
        return `
      <div class="cp-verdict-hero">
        <div class="cp-v-top">
          <span class="cp-v-badge">🏆 长期通勤最省方案</span>
          <span class="cp-v-period">已算穿未来 12 个月（含节假日）</span>
        </div>
        <div class="cp-v-main">
          <span class="cp-v-name">全程刷码最省（满 90 打 9 折）</span>
          <span class="cp-v-cost">¥${unitCostYuan}<span style="font-size:15px;font-weight:700">/${unitLabel}</span></span>
        </div>
        <div class="cp-v-metrics">
          <span class="cp-v-save-pill neutral">直接刷码即最省（买次卡更贵）</span>
          <span class="cp-v-sub">
            未来 12 个月均价 <b>¥${unitCostYuan}/${unitLabel}</b> · 共 ${unitCount} ${unitLabel}
          </span>
        </div>
      </div>`;
      }
      const b0 = visibleBuys[0];
      const b1 = visibleBuys[1];
      const firstTitle =
        b0.preCashCount > 0
          ? `先刷 ${b0.preCashCount} 次码，${fmtDate(b0.dateStr)} 开 ${b0.n} 次卡`
          : `先买 ${b0.n} 次计次票`;
      const subText = (() => {
        if (b0.usedOutStr && b1) {
          return `预计 <b>${fmtDate(b0.usedOutStr)}</b> 用完 → <b>${fmtDate(b1.dateStr)}</b> 续购 ${b1.n} 次卡${
            b1.gapHolidays?.length ? `（中间避开${b1.gapHolidays.join('、')}）` : ''
          }`;
        }
        if (b1) {
          return `有效至 <b>${fmtDate(b0.validToStr)}</b> → <b>${fmtDate(b1.dateStr)}</b> 续购 ${b1.n} 次卡${
            b1.gapHolidays?.length ? `（避开${b1.gapHolidays.join('、')}）` : ''
          }`;
        }
        return `有效至 <b>${fmtDate(b0.validToStr)}</b>`;
      })();
      return `
      <div class="cp-verdict-hero">
        <div class="cp-v-top">
          <span class="cp-v-badge">🏆 长期通勤 · 首张建议买</span>
          <span class="cp-v-period">已算穿未来 12 个月 · 均价 ¥${unitCostYuan}/${unitLabel}</span>
        </div>
        <div class="cp-v-main">
          <span class="cp-v-name">${firstTitle}</span>
          <span class="cp-v-cost">¥${b0.price}</span>
        </div>
        <div class="cp-v-metrics">
          ${
            saveCashTotal > 0
              ? `<span class="cp-v-save-pill">12 个月比刷码立省 ¥${saveCashTotal.toFixed(1).replace(/\.0$/, '')}</span>`
              : `<span class="cp-v-save-pill neutral">直接刷码即最省</span>`
          }
          <span class="cp-v-sub">${subText}</span>
        </div>
      </div>`;
    })();

    const tableHtml = `
      <div class="ledger-table-wrap">
        <table class="ledger-table cp-table">
          <thead>
            <tr>
              <th>购票方案</th>
              <th>周期支出</th>
              <th>对比刷码</th>
              <th>明细</th>
            </tr>
          </thead>
          <tbody>
            ${evalRes.sortedPlans
              .map((p, idx) => {
                const isBest = idx === 0;
                const save = Math.round((evalRes.newPayAsYouGo - p.cost) * 10) / 10;
                return `
                  <tr class="${isBest ? 'is-best' : ''}">
                    <td><b>${p.shortName}</b>${isBest ? '<span class="best-tag">最省</span>' : ''}</td>
                    <td style="font-family:var(--mono);font-weight:700">¥${p.cost.toFixed(1).replace(/\.0$/, '')}</td>
                    <td style="color:${save > 0 ? '#0f8a5f' : save < 0 ? '#dc2626' : '#64748b'};font-weight:600">
                      ${save > 0 ? `省¥${save}` : save < 0 ? `多¥${Math.abs(save)}` : '基准'}
                    </td>
                    <td style="color:#475569;font-size:12px">${p.detail}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>`;

    const details31Html =
      !hasCustomEnd && !hasTransfer
        ? `<details class="cp-31d-details">
             <summary>展开本周期 31 天（${fmtDate(evalRes.startDate)}–${fmtDate(evalRes.endDate)}）单期方案对照：${evalRes.best.shortName} ¥${evalRes.best.cost.toFixed(1).replace(/\.0$/, '')} ▾</summary>
             ${tableHtml}
           </details>`
        : '';

    verdictEl.innerHTML = `
      ${heroHtml}

      ${multiHtml}
      ${details31Html}

      <div class="cp-share-actions">
        <button type="button" class="btn-primary" id="cp-share-btn">📤 分享省钱账单</button>
        <button type="button" class="btn-secondary" id="cp-copy-link-btn">🔗 复制方案链接</button>
      </div>

      <button type="button" class="cp-group-banner-btn" id="cp-join-group-btn">
        <span>🚇 算完账单想吐槽涨价 / 找同路搭子？</span>
        <b>加入「上海地铁牛马群」→</b>
      </button>

      <div class="cp-bus-note">
        <div><b>💡 已买卡临时聚餐/多出门怎么刷？</b>卡到期用不完时统统刷次卡；本来能用完时，<b>¥3–4 短途刷散票，≥¥6 中长途刷次卡</b>（用完即续）。</div>
        <div style="margin-top:4px"><b>📌 换乘口径：</b>公交⇄地铁换乘立减 1 元（公交→地铁先减 1 元再计满 90 与 9 折，地铁→公交减在公交段；次卡不叠加）；<b>市域机场线</b>不适用地铁计次票，但计入自然月满 90 元 9 折（可在左侧「更多微调」中切换测算）。</div>
      </div>
    `;

    const optBtn = verdictEl.querySelector('#cp-apply-opt');
    if (optBtn) {
      optBtn.addEventListener('click', () => {
        state.startDateStr = optBtn.dataset.date;
        calPage = 0;
        state.customOverrides.clear();
        render();
      });
    }
    const multiToggleBtn = verdictEl.querySelector('#cp-multi-toggle-btn');
    if (multiToggleBtn) {
      multiToggleBtn.addEventListener('click', () => {
        multiExpanded = !multiExpanded;
        render();
      });
    }
    const shareBtn = verdictEl.querySelector('#cp-share-btn');
    if (shareBtn && onOpenShare) shareBtn.addEventListener('click', onOpenShare);

    const copyBtn = verdictEl.querySelector('#cp-copy-link-btn');
    if (copyBtn && onCopyShareLink) {
      copyBtn.addEventListener('click', async () => {
        const ok = await onCopyShareLink();
        copyBtn.textContent = ok ? '已复制链接 ✓' : '已更新地址栏';
        setTimeout(() => {
          copyBtn.textContent = '🔗 复制方案链接';
        }, 1800);
      });
    }

    // 同步手机端底部悬浮迷你结论条
    const stickyTitleEl = mountEl.querySelector('#cp-sticky-title');
    const stickySubEl = mountEl.querySelector('#cp-sticky-sub');
    if (stickyTitleEl && stickySubEl) {
      if (!multi || multi.trips === 0) {
        stickyTitleEl.textContent = '暂无通勤行程 · ¥0';
        stickySubEl.textContent = '所选区间内无通勤日';
      } else if (hasCustomEnd) {
        const endCost = Math.round((multi.cost / 100) * 10) / 10;
        const b0 = visibleBuys[0];
        stickyTitleEl.textContent = !multi.buys.length
          ? `全程刷码最省 · ¥${endCost.toFixed(1).replace(/\.0$/, '')}`
          : multi.buys.length === 1
            ? `买 ${b0.n} 次卡 · 共 ¥${endCost.toFixed(1).replace(/\.0$/, '')}`
            : `共 ${multi.buys.length} 张卡 · ¥${endCost.toFixed(1).replace(/\.0$/, '')}`;
        stickySubEl.textContent = `${fmtDate(multi.startDate)}–${fmtDate(multi.endDate)} · 均价 ¥${unitCostYuan}/${unitLabel}`;
      } else if (visibleBuys.length === 0) {
        stickyTitleEl.textContent = `全程刷码最省 · ¥${unitCostYuan}/${unitLabel}`;
        stickySubEl.textContent = '满 90 元打 9 折（买次卡更贵）';
      } else {
        const b0 = visibleBuys[0];
        stickyTitleEl.textContent = `首张买 ${b0.n} 次卡 · ¥${b0.price}`;
        stickySubEl.textContent =
          saveCashTotal > 0
            ? `12 个月省 ¥${saveCashTotal.toFixed(1).replace(/\.0$/, '')} · 均价 ¥${unitCostYuan}/${unitLabel}`
            : `均价 ¥${unitCostYuan}/${unitLabel}`;
      }
    }

    const yearList = buildYearOverview({
      primaryOld: state.primaryOld,
      primaryNew: state.primaryNew,
      returnOld: retOld,
      returnNew: retNew,
      perDayTrips: activePerDayTrips,
      thirdNew: activeThirdNew,
      scheduleMode: state.scheduleMode,
      customSched: getActiveCustomSched(),
      holidayMode: state.holidayMode,
      windowDays: state.windowDays,
    });
    const yearGrid = mountEl.querySelector('#cp-year-grid');
    yearGrid.innerHTML = yearList
      .map((m) => {
        const isCurrent = state.startDateStr.startsWith(m.ym);
        const isPack = m.best.kind !== 'payg';
        return `
          <button type="button" class="cp-month-card ${isCurrent ? 'active' : ''}" data-first="${m.firstWorkday}">
            <div class="cp-mc-top">
              <b>${m.label}</b>
              ${m.holidays.length ? `<span class="cp-mc-hol">${m.holidays.join('/')}</span>` : ''}
            </div>
            <div class="cp-mc-days">${m.monthWorkDays} 天班 · 周期${m.cycleWorkDays}天</div>
            <div class="cp-mc-plan ${isPack ? 'pack' : 'payg'}">${m.best.shortName}</div>
            <div class="cp-mc-cost">¥${m.best.cost.toFixed(0)}</div>
          </button>
        `;
      })
      .join('');

    yearGrid.querySelectorAll('.cp-month-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.startDateStr = btn.dataset.first;
        calPage = 0;
        state.customOverrides.clear();
        render();
      });
    });
  }

  const handleFareSelect = (nf) => {
    state.primaryNew = nf;
    state.primaryOld = inferOldFare(nf);
    state.boundRouteText = '';
    state.routeLabel = `单程 ¥${nf}（推算旧 ¥${state.primaryOld} → 新 ¥${nf}）`;
    trackEvent('cp_fare_select', `¥${nf}`, { fare: nf });
    render();
  };

  mountEl.querySelectorAll('#cp-fare-grid .cp-fare-btn[data-fare]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handleFareSelect(Number(btn.dataset.fare));
    });
  });

  const longDrawer = mountEl.querySelector('#cp-long-fare-drawer');
  const moreBtn = mountEl.querySelector('#cp-btn-more-fares');
  if (moreBtn && longDrawer) {
    moreBtn.addEventListener('click', () => {
      longDrawer.hidden = !longDrawer.hidden;
    });
  }
  const longClose = mountEl.querySelector('#cp-long-fare-close');
  if (longClose && longDrawer) {
    longClose.addEventListener('click', () => {
      longDrawer.hidden = true;
    });
  }
  mountEl.querySelectorAll('#cp-long-fare-drawer .cp-fare-btn[data-fare]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handleFareSelect(Number(btn.dataset.fare));
    });
  });

  startInput.addEventListener('change', () => {
    if (startInput.value) {
      let val = startInput.value;
      if (val < '2026-12-01') val = '2026-12-01';
      if (val > '2027-12-31') val = '2027-12-31';
      state.startDateStr = val;
      startInput.value = val;
      calPage = 0;
      state.customOverrides.clear();
      render();
    }
  });

  mountEl.querySelectorAll('.cp-scene-pills .quick-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.startDateStr = btn.dataset.scene;
      calPage = 0;
      state.customOverrides.clear();
      render();
    });
  });

  mountEl.querySelectorAll('#cp-sched-switch .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.scheduleMode = btn.dataset.sched;
      mountEl.querySelectorAll('#cp-sched-switch .seg-btn').forEach((b) =>
        b.classList.toggle('active', b.dataset.sched === state.scheduleMode)
      );
      calPage = 0;
      state.customOverrides.clear();
      trackEvent('cp_sched_change', state.scheduleMode);
      render();
    });
  });

  mountEl.querySelector('#cp-noadj-chip')?.addEventListener('click', () => {
    state.holidayMode = state.holidayMode === 'noAdjust' ? 'full' : 'noAdjust';
    state.customSched.skipHolidays = true;
    state.customOverrides.clear();
    trackEvent('cp_hol_mode_change', state.holidayMode);
    render();
  });

  mountEl.querySelector('#cp-cal-prev')?.addEventListener('click', () => {
    if (calPage > 0) {
      calPage--;
      render();
    }
  });
  mountEl.querySelector('#cp-cal-next')?.addEventListener('click', () => {
    if (calPage < getMaxCalPages() - 1) {
      calPage++;
      render();
    }
  });

  let extraTimer = null;
  const extraLbl = mountEl.querySelector('#cp-extra-lbl');
  const applyExtraRender = () => {
    clearTimeout(extraTimer);
    extraTimer = null;
    const val = Number(extraSlider.value);
    if (state.extraTrips !== val) {
      state.extraTrips = val;
      render();
    }
  };
  extraSlider.addEventListener('input', () => {
    const val = Number(extraSlider.value);
    if (extraLbl) extraLbl.textContent = `${val} 次`;
    if (extraFareRow) extraFareRow.hidden = val === 0;
    clearTimeout(extraTimer);
    extraTimer = setTimeout(() => {
      state.extraTrips = val;
      render();
    }, 220);
  });
  extraSlider.addEventListener('change', applyExtraRender);
  mountEl.querySelector('#cp-extra-minus')?.addEventListener('click', () => {
    if (state.extraTrips > 0) {
      state.extraTrips -= 1;
      render();
    }
  });
  mountEl.querySelector('#cp-extra-plus')?.addEventListener('click', () => {
    if (state.extraTrips < 30) {
      state.extraTrips += 1;
      render();
    }
  });

  mountEl.querySelectorAll('#cp-pertrips-switch .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const n = Number(btn.dataset.ptrips);
      state.perDayTrips = [1, 2, 3].includes(n) ? n : 2;
      trackEvent('cp_trips_change', `${state.perDayTrips}`, { trips: state.perDayTrips });
      render();
    });
  });

  const setThirdFare = (rawVal) => {
    const clamped = Math.min(15, Math.max(3, Math.round(Number(rawVal) || state.primaryNew)));
    state.thirdNew = clamped === state.primaryNew ? 0 : clamped;
    render();
  };
  mountEl.querySelector('#cp-third-same')?.addEventListener('click', () => {
    state.thirdNew = 0;
    render();
  });
  mountEl.querySelector('#cp-third-minus')?.addEventListener('click', () => {
    const cur = state.thirdNew > 0 ? state.thirdNew : state.primaryNew;
    if (cur > 3) setThirdFare(cur - 1);
  });
  mountEl.querySelector('#cp-third-plus')?.addEventListener('click', () => {
    const cur = state.thirdNew > 0 ? state.thirdNew : state.primaryNew;
    if (cur < 15) setThirdFare(cur + 1);
  });
  const thirdInputEl = mountEl.querySelector('#cp-third-input');
  let thirdInputTimer = null;
  thirdInputEl?.addEventListener('input', () => {
    clearTimeout(thirdInputTimer);
    thirdInputTimer = setTimeout(() => {
      const n = Number(thirdInputEl.value);
      if (Number.isFinite(n) && n >= 3 && n <= 15) {
        setThirdFare(n);
      }
    }, 180);
  });
  thirdInputEl?.addEventListener('change', () => {
    clearTimeout(thirdInputTimer);
    setThirdFare(thirdInputEl.value);
  });

  mountEl.querySelectorAll('#cp-extra-fare-group .quick-fare-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.extraNew = Number(btn.dataset.efare);
      mountEl.querySelectorAll('#cp-extra-fare-group .quick-fare-chip').forEach((b) =>
        b.classList.toggle('active', Number(b.dataset.efare) === state.extraNew)
      );
      render();
    });
  });

  const setReturnFare = (rawVal) => {
    const clamped = Math.min(15, Math.max(3, Math.round(Number(rawVal) || state.primaryNew)));
    state.returnNew = clamped === state.primaryNew ? 0 : clamped;
    render();
  };
  mountEl.querySelector('#cp-return-same')?.addEventListener('click', () => {
    state.returnNew = 0;
    render();
  });
  mountEl.querySelector('#cp-return-minus')?.addEventListener('click', () => {
    const cur = state.returnNew > 0 ? state.returnNew : state.primaryNew;
    if (cur > 3) setReturnFare(cur - 1);
  });
  mountEl.querySelector('#cp-return-plus')?.addEventListener('click', () => {
    const cur = state.returnNew > 0 ? state.returnNew : state.primaryNew;
    if (cur < 15) setReturnFare(cur + 1);
  });
  const retInputEl = mountEl.querySelector('#cp-return-input');
  let retInputTimer = null;
  retInputEl?.addEventListener('input', () => {
    clearTimeout(retInputTimer);
    retInputTimer = setTimeout(() => {
      const n = Number(retInputEl.value);
      if (Number.isFinite(n) && n >= 3 && n <= 15) {
        setReturnFare(n);
      }
    }, 180);
  });
  retInputEl?.addEventListener('change', () => {
    clearTimeout(retInputTimer);
    setReturnFare(retInputEl.value);
  });

  let priorTimer = null;
  priorInput.addEventListener('input', () => {
    const val = Math.max(0, Number(priorInput.value) || 0);
    clearTimeout(priorTimer);
    priorTimer = setTimeout(() => {
      state.priorMonthSpent = val;
      render();
    }, 200);
  });
  priorInput.addEventListener('change', () => {
    clearTimeout(priorTimer);
    const val = Math.max(0, Number(priorInput.value) || 0);
    if (state.priorMonthSpent !== val) {
      state.priorMonthSpent = val;
      render();
    }
  });

  // 自定义排班事件（按星期 & 按轮班做X休Y）
  mountEl.querySelectorAll('#cp-cs-kind .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.customSched.kind = btn.dataset.cskind;
      state.customOverrides.clear();
      render();
    });
  });

  mountEl.querySelectorAll('#cp-cs-wd-pane .cp-wd-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wd = Number(btn.dataset.wd);
      const set = new Set(state.customSched.weekdays);
      if (set.has(wd)) {
        if (set.size > 1) set.delete(wd);
      } else {
        set.add(wd);
      }
      state.customSched.weekdays = [...set];
      state.customOverrides.clear();
      render();
    });
  });

  mountEl.querySelectorAll('#cp-cs-presets-wd [data-wdpreset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cnt = Number(btn.dataset.wdpreset);
      state.customSched.weekdays = cnt === 4 ? [1, 2, 3, 4] : [1, 3, 5];
      state.customOverrides.clear();
      render();
    });
  });

  const rotWorkIn = mountEl.querySelector('#cp-rot-work');
  const rotRestIn = mountEl.querySelector('#cp-rot-rest');
  rotWorkIn?.addEventListener('input', () => {
    state.customSched.workDays = Math.max(1, Math.min(14, Number(rotWorkIn.value) || 1));
    state.customOverrides.clear();
    render();
  });
  rotRestIn?.addEventListener('input', () => {
    state.customSched.restDays = Math.max(1, Math.min(14, Number(rotRestIn.value) || 1));
    state.customOverrides.clear();
    render();
  });
  mountEl.querySelectorAll('#cp-cs-presets-rot [data-rot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [w, r] = btn.dataset.rot.split(',').map(Number);
      state.customSched.workDays = w;
      state.customSched.restDays = r;
      if (rotWorkIn) rotWorkIn.value = String(w);
      if (rotRestIn) rotRestIn.value = String(r);
      state.customOverrides.clear();
      render();
    });
  });

  // 截止日期（可选）
  const endDateIn = mountEl.querySelector('#cp-end-date');
  const endClearBtn = mountEl.querySelector('#cp-end-clear');
  endDateIn?.addEventListener('change', () => {
    let v = endDateIn.value || '';
    const cap400 = addDays(state.startDateStr, 399);
    const maxEnd = cap400 < '2027-12-31' ? cap400 : '2027-12-31';
    if (v && v < state.startDateStr) v = state.startDateStr;
    if (v && v > maxEnd) {
      endClampedMsg = `单次最多精算 400 天，已自动截齐至 ${maxEnd}`;
      v = maxEnd;
    } else {
      endClampedMsg = '';
    }
    state.endDateStr = v;
    render();
  });

  // 手机端悬浮迷你结论条显隐与跳转
  const stickyBar = mountEl.querySelector('#cp-mobile-sticky-bar');
  const stickyGoto = mountEl.querySelector('#cp-sticky-goto');
  const verdictMount = mountEl.querySelector('#cp-verdict');
  stickyGoto?.addEventListener('click', () => {
    verdictMount?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  mountEl.querySelector('#cp-sticky-share')?.addEventListener('click', () => {
    onOpenShare?.();
  });
  if (stickyBar && verdictMount && typeof IntersectionObserver !== 'undefined') {
    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        stickyBar.hidden = Boolean(entry && entry.isIntersecting);
      },
      { threshold: 0.08 }
    );
    obs.observe(verdictMount);
  }
  endClearBtn?.addEventListener('click', () => {
    endClampedMsg = '';
    state.endDateStr = '';
    render();
  });

  // 接驳 / 换乘（纯地铁 / 公交¥2 / 市域机场线）
  mountEl.querySelectorAll('#cp-transfer-switch .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.transferMode = btn.dataset.tmode;
      trackEvent('cp_transfer_change', state.transferMode);
      render();
    });
  });

  // 常用方案手动存档条（支持自己 / 闺蜜 / 朋友多套方案互不覆盖）
  function snapshotCurrentPrefs() {
    return {
      primaryNew: state.primaryNew,
      primaryOld: state.primaryOld,
      scheduleMode: state.scheduleMode,
      holidayMode: state.holidayMode,
      customSched: { ...state.customSched, weekdays: [...state.customSched.weekdays] },
      perDayTrips: state.perDayTrips,
      returnNew: state.returnNew,
      thirdNew: state.thirdNew,
      extraTrips: state.extraTrips,
      extraNew: state.extraNew,
      transferMode: state.transferMode,
      suburbanFare: state.suburbanFare,
      metroLeg2Fare: state.metroLeg2Fare,
      priorMonthSpent: state.priorMonthSpent,
      endDateStr: state.endDateStr,
      routeLabel: state.routeLabel,
    };
  }

  function applyProfilePrefs(prefs) {
    if (!prefs) return;
    state.primaryNew = prefs.primaryNew ?? state.primaryNew;
    state.primaryOld = prefs.primaryOld ?? inferOldFare(state.primaryNew);
    state.scheduleMode = prefs.scheduleMode || 'standard';
    state.holidayMode = HOLIDAY_MODES.includes(prefs.holidayMode)
      ? prefs.holidayMode
      : prefs.customSched && prefs.customSched.skipHolidays === false
        ? 'none'
        : 'full';
    if (prefs.customSched) {
      state.customSched = {
        kind: prefs.customSched.kind === 'rotation' ? 'rotation' : 'weekdays',
        weekdays: Array.isArray(prefs.customSched.weekdays) ? [...prefs.customSched.weekdays] : [1, 2, 3, 4],
        workDays: prefs.customSched.workDays ?? 1,
        restDays: prefs.customSched.restDays ?? 1,
        skipHolidays: prefs.customSched.skipHolidays !== false,
      };
    }
    state.perDayTrips = [1, 2, 3].includes(prefs.perDayTrips) ? prefs.perDayTrips : 2;
    state.returnNew = prefs.returnNew ?? 0;
    state.thirdNew = prefs.thirdNew ?? 0;
    state.extraTrips = prefs.extraTrips ?? 0;
    state.extraNew = prefs.extraNew ?? 4;
    state.transferMode = prefs.transferMode || 'none';
    state.suburbanFare = prefs.suburbanFare ?? 12;
    state.metroLeg2Fare = prefs.metroLeg2Fare ?? 0;
    state.priorMonthSpent = prefs.priorMonthSpent ?? 0;
    state.endDateStr = prefs.endDateStr || '';
    state.routeLabel = prefs.routeLabel || `直接按单程 ¥${state.primaryNew} 测算`;
    state.boundRouteText = '';
    state.leaveDays = 0;
    state.customOverrides.clear();
  }

  const headSaveBtn = mountEl.querySelector('#cp-head-save-btn');
  headSaveBtn?.addEventListener('click', () => {
    showProfileForm = true;
    renderProfilesBar();
    const inp = mountEl.querySelector('#cp-prof-name-in');
    inp?.focus();
    inp?.select();
  });

  mountEl.querySelector('#cp-open-pass-advisor')?.addEventListener('click', () => {
    onOpenPassAdvisor?.(state);
  });

  function renderProfilesBar() {
    const bar = mountEl.querySelector('#cp-profiles-bar');
    if (!bar) return;
    if (activeProfileId) {
      const curProf = savedProfiles.find((x) => x.id === activeProfileId);
      if (!curProf || JSON.stringify(curProf.prefs) !== JSON.stringify(snapshotCurrentPrefs())) {
        activeProfileId = '';
      }
    }
    const shouldShow = savedProfiles.length > 0 || showProfileForm;
    bar.hidden = !shouldShow;
    if (headSaveBtn) headSaveBtn.hidden = shouldShow;
    if (!shouldShow) return;

    const pillsHtml = savedProfiles
      .map(
        (p) => `
        <span class="cp-prof-pill ${p.id === activeProfileId ? 'active' : ''}">
          <button type="button" class="cp-prof-load" data-pid="${p.id}" title="载入此方案">
            ${escapeProfileHtml(p.name)} · ¥${p.prefs.primaryNew}
          </button>
          <button type="button" class="cp-prof-del" data-pdel="${p.id}" title="删除此方案">×</button>
        </span>`
      )
      .join('');

    const formHtml = showProfileForm
      ? `<span class="cp-prof-inline-form">
           <input type="text" id="cp-prof-name-in" class="cp-prof-name-in" maxlength="10" placeholder="如：我的 / 闺蜜" value="${escapeProfileHtml(savedProfiles.length === 0 ? '我的通勤' : `方案${savedProfiles.length + 1}`)}" />
           <button type="button" class="cp-prof-confirm" id="cp-prof-confirm">保存</button>
           <button type="button" class="cp-prof-cancel" id="cp-prof-cancel">取消</button>
         </span>`
      : `<button type="button" class="cp-prof-save-btn" id="cp-prof-open-save" ${savedProfiles.length >= 4 ? 'title="最多存4套，可先删掉旧的或同名覆盖"' : ''}>💾 保存当前方案</button>`;

    const ms = getMetroMemberState();
    const labelTitle = ms.loggedIn
      ? '已开启多端云同步，电脑与手机共享常用方案'
      : '方案仅保存在当前浏览器本地（微信与外部浏览器不互通）';
    const syncHintHtml = ms.enabled && !ms.loggedIn
      ? `<button type="button" class="cp-prof-sync-link" id="cp-prof-sync-login" style="border:none;background:none;padding:0;margin-left:4px;font-size:11.5px;color:#2563eb;font-weight:600;cursor:pointer;text-decoration:underline;text-underline-offset:2px;">登录可跨设备同步 →</button>`
      : '';

    bar.innerHTML = `
      <span class="cp-prof-label" title="${labelTitle}">📋 常用方案${syncHintHtml}</span>
      <div class="cp-prof-list">
        ${pillsHtml}
        ${formHtml}
      </div>
    `;

    bar.querySelector('#cp-prof-sync-login')?.addEventListener('click', () => {
      openMetroLoginModal();
    });

    bar.querySelectorAll('.cp-prof-load').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = savedProfiles.find((x) => x.id === btn.dataset.pid);
        if (!found) return;
        activeProfileId = found.id;
        applyProfilePrefs(found.prefs);
        trackEvent('cp_profile_load', found.name);
        render();
      });
    });

    bar.querySelectorAll('.cp-prof-del').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        savedProfiles = savedProfiles.filter((x) => x.id !== btn.dataset.pdel);
        if (activeProfileId === btn.dataset.pdel) activeProfileId = '';
        saveSavedProfiles(savedProfiles);
        scheduleMetroProfilesPush(savedProfiles);
        renderProfilesBar();
      });
    });

    bar.querySelector('#cp-prof-open-save')?.addEventListener('click', () => {
      showProfileForm = true;
      renderProfilesBar();
      const inp = bar.querySelector('#cp-prof-name-in');
      inp?.focus();
      inp?.select();
    });

    bar.querySelector('#cp-prof-cancel')?.addEventListener('click', () => {
      showProfileForm = false;
      renderProfilesBar();
    });

    const doSave = () => {
      const inp = bar.querySelector('#cp-prof-name-in');
      const rawName = (inp?.value || '').trim().slice(0, 10) || `方案${savedProfiles.length + 1}`;
      const existingIdx = savedProfiles.findIndex((x) => x.name === rawName);
      const id = existingIdx >= 0 ? savedProfiles[existingIdx].id : `p_${Date.now().toString(36)}`;
      const rec = { id, name: rawName, savedAt: Date.now(), prefs: snapshotCurrentPrefs() };
      if (existingIdx >= 0) {
        savedProfiles[existingIdx] = rec;
      } else {
        if (savedProfiles.length >= 4) savedProfiles.shift();
        savedProfiles.push(rec);
      }
      activeProfileId = id;
      showProfileForm = false;
      saveSavedProfiles(savedProfiles);
      scheduleMetroProfilesPush(savedProfiles);
      trackEvent('cp_profile_save', rawName, { count: savedProfiles.length });
      renderProfilesBar();
    };
    bar.querySelector('#cp-prof-confirm')?.addEventListener('click', doSave);
    bar.querySelector('#cp-prof-name-in')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doSave();
      if (e.key === 'Escape') {
        showProfileForm = false;
        renderProfilesBar();
      }
    });
  }

  window.addEventListener('metro:profiles-synced', () => {
    savedProfiles = loadSavedProfiles();
    renderProfilesBar();
  });
  window.addEventListener('metro:member-changed', () => {
    renderProfilesBar();
  });

  const subFareIn = mountEl.querySelector('#cp-suburban-fare');
  subFareIn?.addEventListener('input', () => {
    state.suburbanFare = Math.max(4, Math.min(26, Number(subFareIn.value) || 4));
    mountEl.querySelectorAll('#cp-suburban-chips [data-sfare]').forEach((b) =>
      b.classList.toggle('active', Number(b.dataset.sfare) === state.suburbanFare)
    );
    render();
  });
  mountEl.querySelectorAll('#cp-suburban-chips [data-sfare]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.suburbanFare = Number(btn.dataset.sfare);
      if (subFareIn) subFareIn.value = String(state.suburbanFare);
      mountEl.querySelectorAll('#cp-suburban-chips [data-sfare]').forEach((b) =>
        b.classList.toggle('active', Number(b.dataset.sfare) === state.suburbanFare)
      );
      render();
    });
  });
  mountEl.querySelectorAll('#cp-metro2-chips [data-m2fare]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.metroLeg2Fare = Number(btn.dataset.m2fare);
      mountEl.querySelectorAll('#cp-metro2-chips [data-m2fare]').forEach((b) =>
        b.classList.toggle('active', Number(b.dataset.m2fare) === state.metroLeg2Fare)
      );
      render();
    });
  });

  clearOvBtn.addEventListener('click', () => {
    calPage = 0;
    state.customOverrides.clear();
    render();
  });

  render();

  return {
    setFare(oldFare, newFare, label, boundRouteText = '') {
      state.primaryOld = oldFare;
      state.primaryNew = newFare;
      state.routeLabel = label;
      state.boundRouteText = boundRouteText;
      render();
    },
    syncStations(oSt, dSt) {
      state.drawerOriginId = oSt ? oSt.id : null;
      state.drawerDestId = dSt ? dSt.id : null;
      cpInO.value = oSt ? oSt.n : '';
      cpInD.value = dSt ? dSt.n : '';
    },
    runDemo() {
      state.primaryNew = 8;
      state.primaryOld = 5;
      state.scheduleMode = 'standard';
      state.startDateStr = defaultStart;
      state.transferMode = 'none';
      state.perDayTrips = 2;
      state.returnNew = 0;
      state.thirdNew = 0;
      state.extraTrips = 0;
      state.boundRouteText = '';
      state.routeLabel = '直接按单程 ¥8 测算（跨区通勤示例）';
      calPage = 0;
      state.customOverrides.clear();
      render();
      verdictMount?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    getState: () => state,
  };
}
