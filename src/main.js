import './styles/main.css';
import { MetroRouter } from './core/router.js';
import {
  MIN_CIRCLE_BUDGET,
  MAX_CIRCLE_BUDGET,
  getNewBudgetKm,
  circleTierColor,
  computeCircleStats,
} from './core/commuteCircle.js';
import { mergeRuntimeCalendarOverrides } from './core/calendarEngine.js';
import { CMS_ENABLED, fetchRuntimeConfig, renderRuntimeBanners } from './core/runtimeConfig.js';
import { initTracker, trackEvent, reportAuditQuery } from './core/tracker.js';
import { initMemberSync, getMetroMemberState, scheduleMetroCloudPush } from './core/memberSync.js';
import { initNewYear2027 } from './components/NewYear2027.js';
import { createSearchBar } from './components/SearchBar.js';
import { createCyclePlanner, inferOldFare } from './components/CyclePlanner.js';
import { createTopoMap } from './components/TopoMap.js';
import { renderResultCard } from './components/ResultCard.js';
import { createFareLadder } from './components/FareLadder.js';
import { drawShareCard, drawCircleShareCard } from './components/ShareCard.js';
import { initChangelogModal } from './components/ChangelogModal.js';
import { createPassAdvisor } from './components/PassAdvisor.js';

const STORAGE_KEY = 'sh_metro_2026_prefs';

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function savePrefs(obj) {
  const stamped = { ...obj, _updatedAt: Date.now() };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stamped));
  } catch {}
  scheduleMetroCloudPush(stamped);
}

function isValidDateStr(s, minStr = '2026-12-01', maxStr = '2027-12-31') {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() + 1 !== m || dt.getDate() !== d) return false;
  if (minStr && s < minStr) return false;
  if (maxStr && s > maxStr) return false;
  return true;
}

function sanitizeOverrides(entries) {
  if (!Array.isArray(entries)) return [];
  const out = [];
  const seen = new Set();
  for (const item of entries) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const [ds, val] = item;
    if (!isValidDateStr(ds, '2026-12-01', '2028-06-30')) continue;
    if (seen.has(ds)) continue;
    seen.add(ds);
    out.push([ds, Boolean(val)]);
    if (out.length >= 60) break;
  }
  return out;
}

function initBetaBanner() {
  const banner = document.getElementById('beta-preview-banner');
  if (!banner) return;
  const p = window.location.pathname;
  const isPreview = p.startsWith('/v3.0') || p.startsWith('/v2.9') || p.startsWith('/v2.8') || p.startsWith('/v2.7') || p.startsWith('/v2.6') || p.startsWith('/metro-preview') || p.includes('/preview');

  if (isPreview) {
    banner.classList.add('is-preview');
    banner.innerHTML = `
      <div class="bpb-left">
        <span class="bpb-badge is-beta">✅ 已转正</span>
        <span class="bpb-text"><strong>v3.0 已正式上线主站</strong>（正式开源 + 官方票价矩阵引擎 + 离线安全隔离），建议直接前往主站使用！</span>
      </div>
      <div class="bpb-right">
        <button type="button" class="bpb-feedback-link" id="bpb-open-feedback" title="提交意见与建议">💡 提建议</button>
        <a href="/" class="bpb-link ghost">前往主站 →</a>
      </div>
    `;
    banner.hidden = false;
    banner.querySelector('#bpb-open-feedback')?.addEventListener('click', () => {
      const fbModal = document.getElementById('feedback-modal');
      if (fbModal) fbModal.hidden = false;
    });
  } else {
    banner.hidden = true;
  }
}

async function bootstrap() {
  const data = window.__METRO_DATA__
    ? window.__METRO_DATA__
    : await (await fetch('./data/metro-data.json')).json();
  const router = new MetroRouter(data);

  // 加载全量官方新票价二进制矩阵（存在且非 0 时优先使用，未收录站对自动兜底现有算法）
  try {
    if (window.__FARE_MATRIX_B64__) {
      const binStr = atob(window.__FARE_MATRIX_B64__);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      router.setFareMatrix(bytes);
    } else {
      const fmRes = await fetch('./data/fare-matrix.bin');
      if (fmRes.ok) {
        const buf = await fmRes.arrayBuffer();
        router.setFareMatrix(new Uint8Array(buf));
      }
    }
  } catch (e) {
    console.warn('[Metro] fare-matrix load skipped', e);
  }

  // 加载本地静态官方核准真值兜底池（与 CMS 运行时动态热更新双轨融合）
  try {
    const localOverrides = await (await fetch('./data/verified_overrides.json')).json();
    router.setOverrides(localOverrides);
  } catch (e) {
    console.warn('[Metro] local overrides load failed', e);
  }
  const stationByName = new Map(data.stations.map((s) => [s.n, s]));

  const params = new URLSearchParams(window.location.search);
  const saved = loadPrefs();

  const paramO = params.get('o');
  const paramD = params.get('d');
  const rawParamFare = params.get('fare') ? Number(params.get('fare')) : null;
  const paramFare =
    rawParamFare !== null && Number.isFinite(rawParamFare) && rawParamFare >= 3 && rawParamFare <= 15
      ? Math.round(rawParamFare)
      : null;
  const rawParamDate = params.get('date');
  const paramDate = isValidDateStr(rawParamDate, '2026-12-01', '2027-12-31') ? rawParamDate : null;
  let preserveInitialFare = Boolean(paramFare);
  const initOrigin = paramO && stationByName.has(paramO) ? stationByName.get(paramO).id : null;
  const initDest = paramD && stationByName.has(paramD) ? stationByName.get(paramD).id : null;

  const isSharedUrl =
    params.has('date') || params.has('fare') || params.has('o') || params.has('sched');
  const fb = (savedVal, defVal) => (isSharedUrl ? defVal : (savedVal ?? defVal));

  const VALID_SCHEDS = ['standard', 'altSat', 'singleOff', 'custom'];
  const rawSched = params.get('sched');
  const paramSched = VALID_SCHEDS.includes(rawSched) ? rawSched : null;
  const savedSched = VALID_SCHEDS.includes(saved.scheduleMode) ? saved.scheduleMode : 'standard';
  const savedStartDate = isValidDateStr(saved.startDateStr, '2026-12-01', '2027-12-31') ? saved.startDateStr : undefined;

  const paramPt = Number(params.get('pt'));
  const paramRet = Number(params.get('ret'));
  const paramT3 = Number(params.get('t3'));
  const paramEx = Number(params.get('ex'));
  const paramExf = Number(params.get('exf'));
  const paramTm = params.get('tm');
  const paramSf = Number(params.get('sf'));
  const paramM2 = Number(params.get('m2'));
  const paramPs = Number(params.get('ps'));
  const paramEnd = params.get('end');
  const paramLv = Number(params.get('lv'));
  const paramCsk = params.get('csk');
  const paramCsw = params.get('csw');
  const paramCsa = Number(params.get('csa'));
  const paramCsr = Number(params.get('csr'));
  const paramCsh = params.get('csh');
  const paramHm = params.get('hm');
  const VALID_HOL_MODES = ['full', 'noAdjust', 'none'];
  const paramOv = params.get('ov');

  const urlOverrides = [];
  if (paramOv) {
    const seenOv = new Set();
    for (const tok of paramOv.split(',')) {
      if (/^\d{8}[01]$/.test(tok)) {
        const ds = `${tok.slice(0, 4)}-${tok.slice(4, 6)}-${tok.slice(6, 8)}`;
        if (isValidDateStr(ds, '2026-12-01', '2028-06-30') && !seenOv.has(ds)) {
          seenOv.add(ds);
          urlOverrides.push([ds, tok[8] === '1']);
          if (urlOverrides.length >= 60) break;
        }
      }
    }
  }

  const urlCustomSched =
    paramCsk === 'weekdays' || paramCsk === 'rotation'
      ? {
          kind: paramCsk,
          weekdays:
            paramCsw && /^[0-6](,[0-6])*$/.test(paramCsw)
              ? paramCsw.split(',').map(Number)
              : [1, 2, 3, 4],
          workDays: Number.isFinite(paramCsa) ? Math.min(14, Math.max(1, Math.round(paramCsa))) : 1,
          restDays: Number.isFinite(paramCsr) ? Math.min(14, Math.max(1, Math.round(paramCsr))) : 1,
          skipHolidays: paramCsh !== '0',
        }
      : null;

  const urlHolidayMode = VALID_HOL_MODES.includes(paramHm)
    ? paramHm
    : paramCsh === '0'
      ? 'none'
      : null;

  const initialCyclePrefs = {
    startDateStr: paramDate || fb(savedStartDate, undefined),
    windowDays: 31,
    scheduleMode: paramSched || fb(savedSched, 'standard'),
    holidayMode:
      urlHolidayMode ||
      (VALID_HOL_MODES.includes(saved.holidayMode) ? saved.holidayMode : null) ||
      (saved.customSched && saved.customSched.skipHolidays === false ? 'none' : 'full'),
    primaryNew: paramFare || fb(saved.primaryNew, 8),
    primaryOld: paramFare ? inferOldFare(paramFare) : fb(saved.primaryOld, 5),
    extraTrips: params.has('ex') && Number.isFinite(paramEx) ? Math.min(30, Math.max(0, Math.round(paramEx))) : fb(saved.extraTrips, 0),
    extraNew: params.has('exf') && Number.isFinite(paramExf) ? Math.min(15, Math.max(3, Math.round(paramExf))) : fb(saved.extraNew, 4),
    returnNew: params.has('ret') && Number.isFinite(paramRet) ? Math.min(15, Math.max(0, Math.round(paramRet))) : fb(saved.returnNew, 0),
    perDayTrips: [1, 2, 3].includes(paramPt) ? paramPt : ([1, 2, 3].includes(fb(saved.perDayTrips, 2)) ? fb(saved.perDayTrips, 2) : 2),
    thirdNew: params.has('t3') && Number.isFinite(paramT3) ? Math.min(15, Math.max(0, Math.round(paramT3))) : fb(saved.thirdNew, 0),
    leaveDays: params.has('lv') && Number.isFinite(paramLv) ? Math.min(20, Math.max(0, Math.round(paramLv))) : fb(saved.leaveDays, 0),
    priorMonthSpent: params.has('ps') && Number.isFinite(paramPs) ? Math.min(300, Math.max(0, Math.round(paramPs))) : fb(saved.priorMonthSpent, 0),
    endDateStr: isValidDateStr(paramEnd, '2026-12-01', '2027-12-31') ? paramEnd : '',
    customSched: urlCustomSched || fb(saved.customSched, null),
    customOverrides: isSharedUrl ? urlOverrides : sanitizeOverrides(saved.customOverrides),
    transferMode: paramTm === 'bus' || paramTm === 'suburban' ? paramTm : (['none', 'bus', 'suburban'].includes(fb(saved.transferMode, 'none')) ? fb(saved.transferMode, 'none') : 'none'),
    suburbanFare: params.has('sf') && Number.isFinite(paramSf) ? Math.min(26, Math.max(4, Math.round(paramSf))) : fb(saved.suburbanFare, 12),
    metroLeg2Fare: params.has('m2') && Number.isFinite(paramM2) ? Math.min(15, Math.max(0, Math.round(paramM2))) : fb(saved.metroLeg2Fare, 0),
  };

  const paramTab = params.get('tab');
  const paramMode = params.get('mode');
  const rawParamBudget = params.get('budget') ? Number(params.get('budget')) : null;
  const roundedBudget = rawParamBudget !== null ? Math.round(rawParamBudget) : null;
  const paramBudget =
    roundedBudget !== null &&
    Number.isFinite(roundedBudget) &&
    roundedBudget >= MIN_CIRCLE_BUDGET &&
    roundedBudget <= MAX_CIRCLE_BUDGET
      ? roundedBudget
      : null;
  const VALID_RADAR_MODES = ['circle', 'diff', 'fare', 'line'];
  const initRadarMode = VALID_RADAR_MODES.includes(paramMode) ? paramMode : 'circle';

  const state = {
    activeTab: 'calc', // 'calc' | 'map'
    originId: initOrigin,
    destId: initDest,
    mapMode: 'topo',
    radarMode: initRadarMode,
    radarFilter: null,
    radarFilterCount: 0,
    circleBudget: paramBudget || 5,
    circleHideOutside: true,
    circleCompareOld: false,
    circlePeekId: null,
    circleStats: null,
    djk: null,
    route: null,
    routeVariant: 'shortest',
    earlyExit: null,
    lastCycleRes: null,
    lastCycleState: null,
  };

  const tooltipEl = document.getElementById('map-tooltip');
  const topoContainer = document.getElementById('topo-container');
  const geoContainer = document.getElementById('geo-container');
  const radarBar = document.getElementById('map-radar-bar');
  const legendItems = document.getElementById('legend-items');
  const legendHint = document.querySelector('#map-legend .legend-hint');
  const circlePickPop = document.getElementById('circle-pick-pop');

  const topoMap = createTopoMap(topoContainer, tooltipEl, {
    data,
    onPickStation: handleMapPick,
  });

  let geoMap = null;
  let geoLoading = false;

  const ladder = createFareLadder(document.getElementById('ladder-mount'));

  function switchTab(tab) {
    if (tab !== 'calc' && tab !== 'map') return;
    state.activeTab = tab;
    trackEvent('metro_tab', tab);
    document.querySelectorAll('#primary-tabs .primary-tab').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.getElementById('tab-panel-calc').classList.toggle('active', tab === 'calc');
    document.getElementById('tab-panel-map').classList.toggle('active', tab === 'map');
    const gFab = document.getElementById('guide-fab');
    if (gFab) gFab.hidden = tab !== 'calc';
    window.scrollTo(0, 0);

    if (tab === 'map') {
      requestAnimationFrame(() => {
        topoMap.render(state);
        if (state.route && state.mapMode === 'topo') {
          topoMap.fitRoute(state.route);
        } else if (state.radarMode === 'circle' && state.circleStats && state.mapMode === 'topo') {
          const visSet = state.circleCompareOld
            ? new Set([...state.circleStats.reachableIds, ...state.circleStats.lostIds])
            : state.circleStats.reachableIds;
          topoMap.fitStations(visSet);
        }
        if (geoMap && state.mapMode === 'geo') {
          geoMap.invalidate();
          geoMap.render(state);
          geoMap.fitCurrent(state);
        }
      });
    }
  }

  document.querySelectorAll('#primary-tabs .primary-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.getElementById('map-jump-btn')?.addEventListener('click', () => switchTab('calc'));

  let suppressUrlSync = true;
  let urlSyncTimer = null;
  function scheduleUrlSync() {
    if (suppressUrlSync) return;
    clearTimeout(urlSyncTimer);
    urlSyncTimer = setTimeout(() => {
      try {
        const nextUrl = buildShareUrl();
        if (nextUrl !== window.location.href) {
          window.history.replaceState(null, '', nextUrl);
        }
      } catch {}
    }, 200);
  }

  function persistAll() {
    const cs = state.lastCycleState;
    if (!cs) return;
    savePrefs({
      startDateStr: cs.startDateStr,
      windowDays: cs.windowDays,
      scheduleMode: cs.scheduleMode,
      holidayMode: cs.holidayMode || 'full',
      primaryNew: cs.primaryNew,
      primaryOld: cs.primaryOld,
      extraTrips: cs.extraTrips,
      extraNew: cs.extraNew,
      returnNew: cs.returnNew || 0,
      perDayTrips: [1, 2, 3].includes(cs.perDayTrips) ? cs.perDayTrips : 2,
      thirdNew: cs.thirdNew || 0,
      customSched: cs.customSched || null,
      customOverrides: cs.customOverrides ? sanitizeOverrides([...cs.customOverrides.entries()]) : [],
      priorMonthSpent: cs.priorMonthSpent,
      transferMode: cs.transferMode || 'none',
      suburbanFare: cs.suburbanFare ?? 12,
      metroLeg2Fare: cs.metroLeg2Fare ?? 0,
    });
    scheduleUrlSync();
  }

  function buildShareUrl() {
    const u = new URL(window.location.href);
    u.search = '';
    if (state.activeTab === 'map') {
      u.searchParams.set('tab', 'map');
      u.searchParams.set('mode', state.radarMode);
      if (state.radarMode === 'circle') {
        u.searchParams.set('budget', String(state.circleBudget));
      }
    }
    if (state.originId !== null) u.searchParams.set('o', data.stations[state.originId].n);
    if (state.destId !== null) u.searchParams.set('d', data.stations[state.destId].n);
    if (state.lastCycleState) {
      const cs = state.lastCycleState;
      u.searchParams.set('fare', String(cs.primaryNew));
      u.searchParams.set('date', cs.startDateStr);
      u.searchParams.set('sched', cs.scheduleMode);
      if (cs.holidayMode && cs.holidayMode !== 'full') {
        u.searchParams.set('hm', cs.holidayMode);
      }
      if (cs.scheduleMode === 'custom' && cs.customSched) {
        u.searchParams.set('csk', cs.customSched.kind);
        if (cs.customSched.kind === 'rotation') {
          u.searchParams.set('csa', String(cs.customSched.workDays));
          u.searchParams.set('csr', String(cs.customSched.restDays));
        } else if (Array.isArray(cs.customSched.weekdays)) {
          u.searchParams.set('csw', cs.customSched.weekdays.join(','));
        }
        if (cs.customSched.skipHolidays === false) u.searchParams.set('csh', '0');
      }
      if (cs.leaveDays > 0) u.searchParams.set('lv', String(cs.leaveDays));
      if (cs.perDayTrips === 1 || cs.perDayTrips === 3) u.searchParams.set('pt', String(cs.perDayTrips));
      if (cs.returnNew > 0 && cs.returnNew !== cs.primaryNew) u.searchParams.set('ret', String(cs.returnNew));
      if (cs.perDayTrips === 3 && cs.thirdNew > 0 && cs.thirdNew !== cs.primaryNew) u.searchParams.set('t3', String(cs.thirdNew));
      if (cs.extraTrips > 0) {
        u.searchParams.set('ex', String(cs.extraTrips));
        u.searchParams.set('exf', String(cs.extraNew));
      }
      if (cs.transferMode === 'bus' || cs.transferMode === 'suburban') {
        u.searchParams.set('tm', cs.transferMode);
        if (cs.transferMode === 'suburban') {
          u.searchParams.set('sf', String(cs.suburbanFare));
          if (cs.metroLeg2Fare > 0) u.searchParams.set('m2', String(cs.metroLeg2Fare));
        }
      }
      if (cs.priorMonthSpent > 0) u.searchParams.set('ps', String(cs.priorMonthSpent));
      if (cs.endDateStr) u.searchParams.set('end', cs.endDateStr);
      if (cs.customOverrides && cs.customOverrides.size > 0) {
        const ovList = [];
        for (const [d, v] of cs.customOverrides.entries()) {
          if (isValidDateStr(d, '2026-12-01', '2028-06-30')) {
            ovList.push(`${d.replace(/-/g, '')}${v ? '1' : '0'}`);
          }
        }
        if (ovList.length > 0 && ovList.length <= 60) {
          u.searchParams.set('ov', ovList.join(','));
        }
      }
    }
    return u.toString();
  }

  async function handleCopyShareLink() {
    const url = buildShareUrl();
    try {
      window.history.replaceState(null, '', url);
    } catch {}
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        return true;
      }
    } catch {}
    return false;
  }

  const cyclePlanner = createCyclePlanner(document.getElementById('cycle-mount'), {
    data,
    initialPrefs: initialCyclePrefs,
    isSharedUrl,
    onResultUpdate: (res, st) => {
      state.lastCycleRes = res;
      state.lastCycleState = st;
    },
    onStateChange: () => persistAll(),
    onOpenShare: openShareModal,
    onCopyShareLink: handleCopyShareLink,
    getShareUrl: buildShareUrl,
    onSelectRoute: (oId, dId) => {
      preserveInitialFare = false;
      state.originId = oId;
      state.destId = dId;
      state.radarFilter = null;
      recomputeAndRender({ syncFare: true });
    },
    onJumpToMap: () => switchTab('map'),
    onOpenPassAdvisor: (cycleState) => {
      passAdvisor.openWithCommute(cycleState);
      if (passModal) passModal.hidden = false;
      trackEvent('pa_open', 'modal');
    },
  });

  const guideModal = document.getElementById('guide-modal');
  const closeGuide = () => {
    if (guideModal) guideModal.hidden = true;
  };
  document.getElementById('guide-close')?.addEventListener('click', closeGuide);
  document.getElementById('guide-got-it')?.addEventListener('click', closeGuide);
  document.getElementById('guide-try-demo')?.addEventListener('click', () => {
    closeGuide();
    cyclePlanner.runDemo?.();
    trackEvent('guide_demo', 'ok');
  });
  guideModal?.addEventListener('click', (e) => {
    if (e.target === guideModal) closeGuide();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && guideModal && !guideModal.hidden) closeGuide();
  });

  const guideFab = document.getElementById('guide-fab');
  const guideFabDot = document.getElementById('guide-fab-dot');
  if (guideFab) {
    const GUIDE_SEEN_KEY = 'sh_metro_2026_guide_seen';
    const GUIDE_POS_KEY = 'sh_metro_2026_guide_fab_pos';
    try {
      if (guideFabDot && !localStorage.getItem(GUIDE_SEEN_KEY)) {
        guideFabDot.hidden = false;
      }
    } catch {}

    const clampFabPos = (left, top) => {
      const rect = guideFab.getBoundingClientRect();
      const w = rect.width || 88;
      const h = rect.height || 36;
      const maxL = Math.max(8, window.innerWidth - w - 8);
      const maxT = Math.max(8, window.innerHeight - h - 8);
      return {
        left: Math.min(maxL, Math.max(8, Math.round(left))),
        top: Math.min(maxT, Math.max(8, Math.round(top))),
      };
    };

    const applyFabPos = (pos) => {
      if (!pos || !Number.isFinite(pos.left) || !Number.isFinite(pos.top)) return;
      const c = clampFabPos(pos.left, pos.top);
      guideFab.style.left = `${c.left}px`;
      guideFab.style.top = `${c.top}px`;
      guideFab.style.right = 'auto';
      guideFab.style.bottom = 'auto';
    };

    try {
      const savedPos = JSON.parse(localStorage.getItem(GUIDE_POS_KEY) || 'null');
      if (savedPos) applyFabPos(savedPos);
    } catch {}

    window.addEventListener('resize', () => {
      if (guideFab.style.left && guideFab.style.top) {
        applyFabPos({
          left: parseFloat(guideFab.style.left),
          top: parseFloat(guideFab.style.top),
        });
      }
    });

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;

    guideFab.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      const rect = guideFab.getBoundingClientRect();
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      startLeft = rect.left;
      startTop = rect.top;
      guideFab.setPointerCapture?.(e.pointerId);
    });

    guideFab.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) > 6) {
        moved = true;
        guideFab.classList.add('is-dragging');
      }
      if (moved) {
        applyFabPos({ left: startLeft + dx, top: startTop + dy });
      }
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      guideFab.classList.remove('is-dragging');
      try {
        guideFab.releasePointerCapture?.(e.pointerId);
      } catch {}
      if (moved) {
        try {
          localStorage.setItem(
            GUIDE_POS_KEY,
            JSON.stringify({
              left: parseFloat(guideFab.style.left),
              top: parseFloat(guideFab.style.top),
            })
          );
        } catch {}
      }
    };
    guideFab.addEventListener('pointerup', endDrag);
    guideFab.addEventListener('pointercancel', endDrag);
    guideFab.addEventListener('click', (e) => {
      if (moved) {
        e.preventDefault();
        moved = false;
        return;
      }
      try {
        localStorage.setItem(GUIDE_SEEN_KEY, '1');
      } catch {}
      if (guideFabDot) guideFabDot.hidden = true;
      if (guideModal) {
        guideModal.hidden = false;
        const gb = guideModal.querySelector('.guide-modal-body');
        if (gb) gb.scrollTop = 0;
      }
      trackEvent('guide_open', 'fab');
    });
  }

  const passModal = document.getElementById('pass-advisor-modal');
  const passAdvisor = createPassAdvisor(document.getElementById('pass-advisor-mount'), {
    onClose: () => {
      if (passModal) passModal.hidden = true;
    },
  });
  document.getElementById('pass-advisor-close')?.addEventListener('click', () => {
    if (passModal) passModal.hidden = true;
  });
  passModal?.addEventListener('click', (e) => {
    if (e.target === passModal) passModal.hidden = true;
  });

  const searchBar = createSearchBar(document.getElementById('search-mount'), {
    data,
    shouldFocusDest: () => state.radarMode !== 'circle',
    onSelectOrigin: (sid) => {
      preserveInitialFare = false;
      state.originId = sid;
      state.radarFilter = null;
      state.circlePeekId = null;
      if (state.originId === state.destId) state.destId = null;
      recomputeAndRender({ syncFare: true });
    },
    onSelectDest: (sid) => {
      preserveInitialFare = false;
      state.destId = sid;
      state.radarFilter = null;
      state.circlePeekId = null;
      if (state.originId === state.destId) state.originId = null;
      recomputeAndRender({ syncFare: true });
    },
    onSwap: () => {
      preserveInitialFare = false;
      [state.originId, state.destId] = [state.destId, state.originId];
      state.radarFilter = null;
      state.circlePeekId = null;
      recomputeAndRender({ syncFare: true });
    },
    onReset: () => {
      preserveInitialFare = false;
      state.originId = null;
      state.destId = null;
      state.radarFilter = null;
      state.circlePeekId = null;
      recomputeAndRender({ syncFare: true });
    },
    onPreset: (oId, dId) => {
      preserveInitialFare = false;
      state.originId = oId;
      state.destId = dId;
      state.radarFilter = null;
      recomputeAndRender({ syncFare: true });
    },
  });

  function renderCirclePickPop() {
    if (!circlePickPop) return;
    if (
      state.radarMode !== 'circle' ||
      state.originId === null ||
      state.route ||
      state.circlePeekId === null ||
      !state.djk
    ) {
      circlePickPop.hidden = true;
      return;
    }
    const oSt = data.stations[state.originId];
    const pSt = data.stations[state.circlePeekId];
    if (!oSt || !pSt || pSt.id === oSt.id) {
      circlePickPop.hidden = true;
      return;
    }

    if (pSt.reg === 0) {
      circlePickPop.innerHTML = `
        <div class="cpp-top">
          <b>${pSt.n}</b>
          <span class="cpp-meta">市域/磁浮专属站 · 独立计价</span>
          <button type="button" class="cpp-close" id="cpp-close-btn" aria-label="关闭">✕</button>
        </div>
      `;
      circlePickPop.hidden = false;
      circlePickPop.querySelector('#cpp-close-btn')?.addEventListener('click', () => {
        state.circlePeekId = null;
        renderCirclePickPop();
        topoMap.render(state);
      });
      return;
    }

    const km = state.djk.dist[pSt.id];
    const fo = state.djk.oldFares[pSt.id];
    const fn = state.djk.newFares[pSt.id];
    const overBudget = fn > state.circleBudget;

    circlePickPop.innerHTML = `
      <div class="cpp-top">
        <div class="cpp-title">
          <b>${oSt.n} → ${pSt.n}</b>
          <span class="cpp-meta">约 ${km.toFixed(1)}km · 旧 ¥${fo} → 新 <b>¥${fn}</b></span>
          ${overBudget ? `<span class="cpp-over-tag">超¥${state.circleBudget}</span>` : ''}
        </div>
        <button type="button" class="cpp-close" id="cpp-close-btn" aria-label="关闭">✕</button>
      </div>
      <div class="cpp-actions">
        <button type="button" class="cpp-btn primary" id="cpp-set-origin">🎯 换它当起点</button>
        <button type="button" class="cpp-btn" id="cpp-view-route">🗺️ 看详细路线</button>
      </div>
    `;
    circlePickPop.hidden = false;

    circlePickPop.querySelector('#cpp-close-btn')?.addEventListener('click', () => {
      state.circlePeekId = null;
      renderCirclePickPop();
      topoMap.render(state);
    });
    circlePickPop.querySelector('#cpp-set-origin')?.addEventListener('click', () => {
      preserveInitialFare = false;
      state.originId = pSt.id;
      state.destId = null;
      state.circlePeekId = null;
      recomputeAndRender({ syncFare: false });
    });
    circlePickPop.querySelector('#cpp-view-route')?.addEventListener('click', () => {
      preserveInitialFare = false;
      state.destId = pSt.id;
      state.circlePeekId = null;
      recomputeAndRender({ syncFare: true });
    });
  }

  function handleMapPick(sid) {
    preserveInitialFare = false;
    state.radarFilter = null;
    if (state.radarMode === 'circle') {
      if (state.originId === null) {
        state.originId = sid;
        state.destId = null;
        state.circlePeekId = null;
        recomputeAndRender({ syncFare: false });
        return;
      }
      if (sid === state.originId) {
        state.circlePeekId = null;
        renderCirclePickPop();
        topoMap.render(state);
        return;
      }
      state.circlePeekId = sid;
      renderCirclePickPop();
      topoMap.render(state);
      return;
    }
    if (state.originId === null) {
      state.originId = sid;
    } else if (state.destId === null && sid !== state.originId) {
      state.destId = sid;
    } else if (sid === state.originId) {
      state.originId = null;
    } else {
      state.destId = sid;
    }
    recomputeAndRender({ syncFare: true });
  }

  function pickHotOriginByName(name) {
    const st = stationByName.get(name);
    if (!st) return;
    preserveInitialFare = false;
    state.originId = st.id;
    state.destId = null;
    state.circlePeekId = null;
    state.radarFilter = null;
    recomputeAndRender({ syncFare: false });
  }

  function updateLegend() {
    if (state.radarMode === 'circle') {
      const tiers = [];
      const topDirect = Math.min(8, state.circleBudget);
      for (let f = 3; f <= topDirect; f++) {
        tiers.push(`<span class="legend-dot"><i style="background:${circleTierColor(f)}"></i>${f}元</span>`);
      }
      if (state.circleBudget > 8) {
        tiers.push(`<span class="legend-dot"><i style="background:#dc2626"></i>9–${state.circleBudget}元</span>`);
      }
      if (state.circleCompareOld) {
        tiers.push(`<span class="legend-dot"><i style="background:#ef4444"></i>调价后失守站</span>`);
      }
      if (state.mapMode === 'geo') {
        tiers.push(`<span class="legend-dot" style="color:#475569">虚线圆：地理直线 ${getNewBudgetKm(state.circleBudget)}km 参考</span>`);
      }
      legendItems.innerHTML = tiers.join('');
    } else if (state.originId !== null && state.radarMode === 'diff') {
      legendItems.innerHTML = `
        <span class="legend-dot"><i style="background:#0f8a5f"></i>不涨 (+0元)</span>
        <span class="legend-dot"><i style="background:#eab308"></i>+1元</span>
        <span class="legend-dot"><i style="background:#f97316"></i>+2元</span>
        <span class="legend-dot"><i style="background:#dc2626"></i>+3元及以上</span>
      `;
    } else if (state.originId !== null && state.radarMode === 'fare') {
      legendItems.innerHTML = `
        <span class="legend-dot"><i style="background:#059669"></i>3元</span>
        <span class="legend-dot"><i style="background:#eab308"></i>4元</span>
        <span class="legend-dot"><i style="background:#0284c7"></i>5–6元</span>
        <span class="legend-dot"><i style="background:#f97316"></i>7–8元</span>
        <span class="legend-dot"><i style="background:#e11d48"></i>9–10元</span>
        <span class="legend-dot"><i style="background:#9f1239"></i>11–15元</span>
      `;
    } else {
      legendItems.innerHTML = `
        <span class="legend-dot"><i style="background:#0284c7"></i>起点</span>
        <span class="legend-dot"><i style="background:#c83e2b"></i>终点 / 虚拟换乘站</span>
        <span class="legend-dot"><i style="background:#94a3b8"></i>虚线：磁浮 / 市域机场线（不调价）</span>
      `;
    }
    if (legendHint) {
      legendHint.textContent =
        state.radarMode === 'circle'
          ? '点图上任意站查看票价 / 切换起点 · 滚轮/双指缩放 · 拖拽平移'
          : '点击站点设为起点/终点 · 滚轮缩放 · 拖拽平移';
    }
  }

  function renderResultCardCurrent() {
    renderResultCard(document.getElementById('result-mount'), {
      data,
      originId: state.originId,
      destId: state.destId,
      djk: state.djk,
      route: state.route,
      routeVariant: state.routeVariant,
      earlyExit: state.earlyExit,
      radarMode: state.radarMode,
      circleBudget: state.circleBudget,
      circleStats: state.circleStats,
      circleCompareOld: state.circleCompareOld,
      onSwitchDest: (sid) => {
        preserveInitialFare = false;
        state.destId = sid;
        state.radarFilter = null;
        recomputeAndRender({ syncFare: true });
      },
      onClearDest: () => {
        preserveInitialFare = false;
        state.destId = null;
        state.radarFilter = null;
        recomputeAndRender({ syncFare: false });
      },
      onSelectRouteVariant: (variant) => {
        if (!state.route || !state.route.fewerTransferRoute) return;
        const next = variant === 'fewer' ? 'fewer' : 'shortest';
        if (state.routeVariant === next) return;
        state.routeVariant = next;
        if (next === 'fewer') {
          state.route.path = state.route.fewerTransferRoute.path;
          state.route.segments = state.route.fewerTransferRoute.segments;
        } else {
          state.route.path = state.route._shortestPath;
          state.route.segments = state.route._shortestSegments;
        }
        if (state.activeTab === 'map') {
          topoMap.render(state);
          if (state.mapMode === 'topo') topoMap.fitRoute(state.route);
          if (geoMap) {
            geoMap.render(state);
            if (state.mapMode === 'geo') geoMap.fitCurrent(state);
          }
        }
        renderResultCardCurrent();
      },
      onPickHotOrigin: pickHotOriginByName,
      onOpenShare: openShareModal,
      onOpenCircleShare: openCircleShareModal,
      onCopyCircleLink: handleCopyShareLink,
      onJumpToCalc: () => switchTab('calc'),
    });
  }

  function updateCircleOnly({ refit = true } = {}) {
    if (state.originId === null || !state.djk) return;
    const oSt = data.stations[state.originId];
    if (!oSt || oSt.reg === 0) return;

    state.circleStats = computeCircleStats(data, state.djk, oSt.id, state.circleBudget);
    if (state.activeTab === 'map') {
      topoMap.render(state);
      if (refit && state.circleStats && state.mapMode === 'topo') {
        const visSet = state.circleCompareOld
          ? new Set([...state.circleStats.reachableIds, ...state.circleStats.lostIds])
          : state.circleStats.reachableIds;
        topoMap.fitStations(visSet);
      }
      if (geoMap) {
        geoMap.render(state);
        if (refit && state.mapMode === 'geo') geoMap.fitCurrent(state);
      }
    }
    renderRadarBar(oSt);
    updateLegend();
    renderResultCardCurrent();
    scheduleUrlSync();
  }

  function renderRadarBar(oSt) {
    if (state.route || state.radarMode === 'line') {
      radarBar.hidden = true;
      return;
    }

    if (state.radarMode === 'circle') {
      if (!oSt || !state.circleStats) {
        radarBar.hidden = true;
        return;
      }

      const cs = state.circleStats;
      const budget = state.circleBudget;
      const maxB = Math.min(
        MAX_CIRCLE_BUDGET,
        Math.max(5, state.djk?.summary?.maxNew || MAX_CIRCLE_BUDGET)
      );

      radarBar.innerHTML = `
        <div class="circle-bar-row">
          <span class="circle-bar-label hide-mobile">通勤预算</span>
          <div class="circle-stepper" role="group" aria-label="通勤圈票价预算步进器">
            <button type="button" class="cs-btn" id="btn-budget-dec" ${budget <= MIN_CIRCLE_BUDGET ? 'disabled' : ''} aria-label="降低1元">−</button>
            <button type="button" class="cs-val ${budget !== 5 ? 'can-reset' : ''}" id="btn-budget-reset" title="${budget !== 5 ? '点击快速回到 5 元黄金通勤圈' : '默认 5 元通勤圈（≤12km）'}">
              <b>¥${budget}</b><small>≤${cs.cutoffKm}km</small>${budget !== 5 ? '<em class="cs-reset-tag">回5元</em>' : ''}
            </button>
            <button type="button" class="cs-btn" id="btn-budget-inc" ${budget >= maxB ? 'disabled' : ''} aria-label="增加1元">+</button>
          </div>
          <div class="circle-toggles-group">
            <button type="button" class="circle-toggle-chip ${state.circleHideOutside ? 'active' : ''}" id="btn-circle-hide" title="切换仅显示可达圈内或展示全网灰底">
              ${state.circleHideOutside ? '✓ 仅显圈内' : '🗺️ 全网底图'}
            </button>
            <button type="button" class="circle-toggle-chip is-compare ${state.circleCompareOld ? 'active' : ''}" id="btn-circle-compare" title="标出调价前能到、调价后超价失守的站点">
              ${state.circleCompareOld ? `📉 失守 ${cs.lostIds.size} 站` : '📉 对比调价前'}
            </button>
          </div>
          <div class="circle-bar-stat">
            可达 <b>${cs.newReachableCount}</b> 站${cs.shrunkCount > 0 ? `<span class="circle-stat-shrink">（较旧规 -${cs.shrunkCount}）</span>` : ''}
          </div>
        </div>
      `;
      radarBar.hidden = false;

      radarBar.querySelector('#btn-budget-dec')?.addEventListener('click', () => {
        if (state.circleBudget > MIN_CIRCLE_BUDGET) {
          state.circleBudget--;
          state.circlePeekId = null;
          updateCircleOnly({ refit: true });
        }
      });
      radarBar.querySelector('#btn-budget-inc')?.addEventListener('click', () => {
        if (state.circleBudget < maxB) {
          state.circleBudget++;
          state.circlePeekId = null;
          updateCircleOnly({ refit: true });
        }
      });
      radarBar.querySelector('#btn-budget-reset')?.addEventListener('click', () => {
        if (state.circleBudget !== 5) {
          state.circleBudget = 5;
          state.circlePeekId = null;
          updateCircleOnly({ refit: true });
        }
      });
      radarBar.querySelector('#btn-circle-hide')?.addEventListener('click', () => {
        state.circleHideOutside = !state.circleHideOutside;
        updateCircleOnly({ refit: false });
      });
      radarBar.querySelector('#btn-circle-compare')?.addEventListener('click', () => {
        state.circleCompareOld = !state.circleCompareOld;
        state.circlePeekId = null;
        updateCircleOnly({ refit: true });
      });
      return;
    }

    if (!state.djk) {
      radarBar.hidden = true;
      return;
    }

    let chips = [];
    if (state.radarMode === 'diff') {
      const s = state.djk.summary;
      chips = [
        { kind: 'diff', key: 'same', label: `不涨 · ${s.same}站`, count: s.same, color: '#0f8a5f' },
        { kind: 'diff', key: 'p1', label: `+1元 · ${s.plus1}站`, count: s.plus1, color: '#b45309' },
        { kind: 'diff', key: 'p2', label: `+2元 · ${s.plus2}站`, count: s.plus2, color: '#ea580c' },
        { kind: 'diff', key: 'p3', label: `+3元 · ${s.plus3}站`, count: s.plus3, color: '#dc2626' },
      ];
    } else {
      const counts = { f3: 0, f4: 0, f56: 0, f78: 0, f9p: 0 };
      for (let i = 0; i < data.stations.length; i++) {
        if (i === oSt.id || data.stations[i].reg === 0) continue;
        const f = state.djk.newFares[i];
        if (f <= 3) counts.f3++;
        else if (f === 4) counts.f4++;
        else if (f <= 6) counts.f56++;
        else if (f <= 8) counts.f78++;
        else counts.f9p++;
      }
      chips = [
        { kind: 'fare', key: 'f3', label: `3元 · ${counts.f3}站`, count: counts.f3, color: '#0f8a5f' },
        { kind: 'fare', key: 'f4', label: `4元 · ${counts.f4}站`, count: counts.f4, color: '#10b981' },
        { kind: 'fare', key: 'f56', label: `5–6元 · ${counts.f56}站`, count: counts.f56, color: '#0284c7' },
        { kind: 'fare', key: 'f78', label: `7–8元 · ${counts.f78}站`, count: counts.f78, color: '#d97706' },
        { kind: 'fare', key: 'f9p', label: `9元+ · ${counts.f9p}站`, count: counts.f9p, color: '#be123c' },
      ];
    }

    radarBar.innerHTML = `
      <span class="radar-title">从「<b>${oSt.n}</b>」出发 → 全网 414 站：</span>
      <div class="radar-chips">
        ${chips
          .map((c) => {
            const active =
              state.radarFilter &&
              state.radarFilter.kind === c.kind &&
              state.radarFilter.key === c.key;
            return `<button type="button" class="radar-chip ${active ? 'active' : ''}" data-kind="${
              c.kind
            }" data-key="${c.key}" data-count="${c.count}" style="--rc:${c.color}">${c.label}</button>`;
          })
          .join('')}
      </div>
      <span class="radar-sub">点击可筛选高亮站点</span>
    `;
    radarBar.hidden = false;

    radarBar.querySelectorAll('.radar-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.kind;
        const key = btn.dataset.key;
        const count = Number(btn.dataset.count);
        if (state.radarFilter && state.radarFilter.kind === kind && state.radarFilter.key === key) {
          state.radarFilter = null;
          state.radarFilterCount = 0;
        } else {
          state.radarFilter = { kind, key };
          state.radarFilterCount = count;
        }
        renderRadarBar(oSt);
        topoMap.render(state);
      });
    });
  }

  function recomputeAndRender({ syncFare = true } = {}) {
    const oSt = state.originId !== null ? data.stations[state.originId] : null;
    const dSt = state.destId !== null ? data.stations[state.destId] : null;

    state.djk = oSt && oSt.reg === 1 ? router.computeAllFrom(oSt.id) : null;
    if (state.djk && state.radarMode === 'circle') {
      const maxB = Math.min(
        MAX_CIRCLE_BUDGET,
        Math.max(5, state.djk.summary?.maxNew || MAX_CIRCLE_BUDGET)
      );
      if (state.circleBudget > maxB) state.circleBudget = maxB;
    }
    state.circleStats =
      state.djk && state.radarMode === 'circle'
        ? computeCircleStats(data, state.djk, oSt.id, state.circleBudget)
        : null;
    state.routeVariant = 'shortest';
    state.route =
      state.djk && dSt && dSt.reg === 1
        ? router.reconstructRoute(oSt.id, dSt.id, state.djk)
        : null;
    if (state.route) {
      state.route._shortestPath = state.route.path;
      state.route._shortestSegments = state.route.segments;
    }
    if (state.route && oSt && dSt && state.fareOverrides) {
      const rawOv =
        state.fareOverrides[`${oSt.n}:${dSt.n}`] ??
        state.fareOverrides[`${dSt.n}:${oSt.n}`] ??
        state.fareOverrides[`${oSt.n}->${dSt.n}`] ??
        state.fareOverrides[`${dSt.n}->${oSt.n}`];
      const ov = typeof rawOv === 'number' ? { newFare: rawOv } : rawOv;
      if (ov && typeof ov === 'object') {
        if (typeof ov.newFare === 'number') state.route.newFare = ov.newFare;
        if (typeof ov.oldFare === 'number') state.route.oldFare = ov.oldFare;
        state.route.diff = state.route.newFare - state.route.oldFare;
        state.route.isVerifiedOverride = true;
        if (ov.reason) state.route.overrideReason = ov.reason;
      }
    }
    state.earlyExit =
      state.route && state.djk ? router.findEarlyExitSaver(state.route, state.djk) : null;

    searchBar.setCircleMode?.(state.radarMode === 'circle' && !state.route);
    searchBar.sync(state.originId, state.destId);
    cyclePlanner.syncStations(oSt, dSt);
    renderCirclePickPop();

    if (state.activeTab === 'map') {
      topoMap.render(state);
      if (state.route && state.mapMode === 'topo') {
        topoMap.fitRoute(state.route);
      } else if (state.radarMode === 'circle' && state.circleStats && state.mapMode === 'topo') {
        const visSet = state.circleCompareOld
          ? new Set([...state.circleStats.reachableIds, ...state.circleStats.lostIds])
          : state.circleStats.reachableIds;
        topoMap.fitStations(visSet);
      }
      if (geoMap) {
        geoMap.render(state);
        if (state.mapMode === 'geo') geoMap.fitCurrent(state);
      }
    }

    renderRadarBar(oSt);
    updateLegend();
    renderResultCardCurrent();

    const mapJumpBar = document.getElementById('map-jump-calc-bar');
    if (mapJumpBar) {
      if (state.route && oSt && dSt) {
        const jt = document.getElementById('map-jump-title');
        if (jt) jt.textContent = `${oSt.n} → ${dSt.n} · 新 ¥${state.route.newFare}`;
        mapJumpBar.hidden = false;
      } else {
        mapJumpBar.hidden = true;
      }
    }

    if (state.route && oSt && dSt) {
      trackEvent('metro_route', `${oSt.n}->${dSt.n}`, {
        oldFare: state.route.oldFare,
        newFare: state.route.newFare,
        km: Number(state.route.km.toFixed(1)),
      });
      reportAuditQuery(oSt.n, dSt.n, state.route.oldFare, state.route.newFare, state.route.km);
      ladder.setRouteKm(state.route.km, `${oSt.n}→${dSt.n}`);
      if (syncFare) {
        cyclePlanner.setFare(
          state.route.oldFare,
          state.route.newFare,
          `${oSt.n} → ${dSt.n}（约 ${state.route.km.toFixed(1)} km · 旧 ¥${state.route.oldFare} → 新 ¥${state.route.newFare}）`,
          `${oSt.n} → ${dSt.n}`
        );
      } else {
        persistAll();
      }
    } else {
      persistAll();
    }
  }

  document.querySelectorAll('#map-mode-switch .seg-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mode = btn.dataset.mode;
      if (mode === state.mapMode) return;
      state.mapMode = mode;

      document.querySelectorAll('#map-mode-switch .seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.mode === mode);
      });

      if (mode === 'topo') {
        geoContainer.classList.remove('active');
        topoContainer.classList.add('active');
      } else {
        topoContainer.classList.remove('active');
        geoContainer.classList.add('active');
        if (!geoMap && !geoLoading) {
          geoLoading = true;
          const mod = await import('./components/GeoMap.js');
          geoMap = mod.createGeoMap(geoContainer, tooltipEl, {
            data,
            onPickStation: handleMapPick,
          });
          geoLoading = false;
        }
        if (geoMap) {
          geoMap.invalidate();
          geoMap.render(state);
          geoMap.fitCurrent(state);
        }
      }
    });
  });

  document.querySelectorAll('#radar-mode-switch .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.radarMode = btn.dataset.radar;
      state.radarFilter = null;
      state.circlePeekId = null;
      document.querySelectorAll('#radar-mode-switch .seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.radar === state.radarMode);
      });
      if (state.radarMode === 'circle' && state.destId !== null) {
        state.destId = null;
      }
      recomputeAndRender({ syncFare: false });
    });
  });

  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    if (state.mapMode === 'topo') topoMap.zoomIn();
    else if (geoMap) geoMap.zoomIn();
  });
  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    if (state.mapMode === 'topo') topoMap.zoomOut();
    else if (geoMap) geoMap.zoomOut();
  });
  document.getElementById('btn-zoom-reset').addEventListener('click', () => {
    if (state.mapMode === 'topo') topoMap.resetView();
    else if (geoMap) geoMap.resetView();
  });

  const mapCardEl = document.querySelector('#tab-panel-map .map-card');
  const mapFsBtn = document.getElementById('btn-map-fullscreen');
  function setMapFullscreen(on) {
    if (!mapCardEl || !mapFsBtn) return;
    mapCardEl.classList.toggle('is-fullscreen', on);
    mapFsBtn.classList.toggle('is-active', on);
    mapFsBtn.textContent = on ? '✕ 退出' : '⛶';
    mapFsBtn.title = on ? '退出全屏' : '全屏看图';
    document.body.style.overflow = on ? 'hidden' : '';
    requestAnimationFrame(() => {
      if (state.mapMode === 'topo') {
        if (state.route) topoMap.fitRoute(state.route);
        else if (state.radarMode === 'circle' && state.circleStats) {
          const visSet = state.circleCompareOld
            ? new Set([...state.circleStats.reachableIds, ...state.circleStats.lostIds])
            : state.circleStats.reachableIds;
          topoMap.fitStations(visSet);
        }
      } else if (geoMap) {
        geoMap.invalidate();
        geoMap.fitCurrent(state);
      }
    });
  }
  mapFsBtn?.addEventListener('click', () => {
    setMapFullscreen(!mapCardEl?.classList.contains('is-fullscreen'));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mapCardEl?.classList.contains('is-fullscreen')) {
      setMapFullscreen(false);
    }
  });

  const shareModal = document.getElementById('share-modal');
  const shareCanvas = document.getElementById('share-canvas');
  const sharePreview = document.getElementById('share-preview');
  const shareWxTip = document.getElementById('share-wx-tip');
  const shareNativeBtn = document.getElementById('share-native');
  const shareCopyImgBtn = document.getElementById('share-copy-img');
  const shareDownloadBtn = document.getElementById('share-download');
  const shareQrToggle = document.getElementById('share-qr-include-params');
  const shareCopyUrlBtn = document.getElementById('share-copy-url-btn');
  const isWeChat = /MicroMessenger/i.test(navigator.userAgent || '');
  if (isWeChat) document.documentElement.classList.add('is-wechat');
  let lastShareDataUrl = '';
  let lastShareBlob = null;
  let lastShareFilename = 'shanghai-metro-2026-plan.png';
  let lastShareKind = 'plan'; // 'plan' | 'circle'
  const shareModalTitle = shareModal?.querySelector('.modal-head h3');

  function getShareTargetUrl() {
    const includeParams = shareQrToggle ? shareQrToggle.checked : true;
    if (!includeParams) {
      return `${window.location.origin}/`;
    }
    const u = new URL(buildShareUrl());
    // 海报二维码始终指向主站（若当前在 /v2.7/ 体验，保留查询参数并保持当前 origin + pathname）
    return u.toString();
  }

  function renderActiveSharePoster() {
    const includeParams = shareQrToggle ? shareQrToggle.checked : true;
    const qrUrl = getShareTargetUrl();
    if (lastShareKind === 'circle') {
      if (!state.circleStats || state.originId === null || !state.djk) return;
      const oSt = data.stations[state.originId];
      if (shareModalTitle) shareModalTitle.textContent = `📤 分享我的「${oSt.n} · ¥${state.circleBudget} 通勤圈」`;
      drawCircleShareCard(shareCanvas, {
        data,
        originSt: oSt,
        djk: state.djk,
        budget: state.circleBudget,
        stats: state.circleStats,
        compareOld: state.circleCompareOld,
        qrUrl,
        includeParams,
      });
      presentShareCanvas(`shanghai-metro-${state.circleBudget}yuan-circle.png`);
    } else {
      if (!state.lastCycleRes || !state.lastCycleState) return;
      if (shareModalTitle) shareModalTitle.textContent = '📤 分享我的 2026 地铁省钱账单';
      drawShareCard(shareCanvas, {
        originName: state.originId !== null ? data.stations[state.originId].n : null,
        destName: state.destId !== null ? data.stations[state.destId].n : null,
        route: state.route,
        cycleRes: state.lastCycleRes,
        cycleState: state.lastCycleState,
        qrUrl,
        includeParams,
      });
      presentShareCanvas('shanghai-metro-2026-plan.png');
    }
  }

  shareQrToggle?.addEventListener('change', () => {
    renderActiveSharePoster();
  });

  shareCopyUrlBtn?.addEventListener('click', async () => {
    const targetUrl = getShareTargetUrl();
    try {
      await navigator.clipboard?.writeText(targetUrl);
      shareCopyUrlBtn.textContent = '已复制 ✓';
      setTimeout(() => {
        shareCopyUrlBtn.textContent = '🔗 复制对应链接';
      }, 1800);
    } catch {
      shareCopyUrlBtn.textContent = '复制失败';
      setTimeout(() => {
        shareCopyUrlBtn.textContent = '🔗 复制对应链接';
      }, 1800);
    }
  });

  function presentShareCanvas(filename) {
    lastShareFilename = filename;
    lastShareDataUrl = shareCanvas.toDataURL('image/png');
    sharePreview.src = lastShareDataUrl;
    lastShareBlob = null;
    if (shareWxTip) shareWxTip.hidden = true;
    if (shareNativeBtn) shareNativeBtn.hidden = true;
    if (shareCopyImgBtn) shareCopyImgBtn.hidden = true;
    if (shareDownloadBtn) {
      shareDownloadBtn.hidden = isWeChat;
      shareDownloadBtn.className = 'btn-primary';
    }
    if (isWeChat) {
      if (shareWxTip) shareWxTip.hidden = false;
      shareModal.hidden = false;
      return;
    }
    shareCanvas.toBlob((blob) => {
      if (!blob) return;
      lastShareBlob = blob;
      const isMobileUa = /Android|iPhone|iPad|iPod|HarmonyOS|Mobile/i.test(navigator.userAgent || '');
      let canNative = false;
      if (isMobileUa) {
        try {
          if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
            const testFile = new File([blob], filename, { type: 'image/png' });
            canNative = navigator.canShare({ files: [testFile] });
          }
        } catch {}
      }
      if (canNative && shareNativeBtn) {
        shareNativeBtn.hidden = false;
        if (shareDownloadBtn) shareDownloadBtn.className = 'btn-secondary';
      } else if (
        shareCopyImgBtn &&
        navigator.clipboard &&
        typeof navigator.clipboard.write === 'function' &&
        typeof ClipboardItem !== 'undefined'
      ) {
        shareCopyImgBtn.hidden = false;
        shareCopyImgBtn.className = 'btn-primary';
        if (shareDownloadBtn) shareDownloadBtn.className = 'btn-secondary';
      }
    }, 'image/png');
    shareModal.hidden = false;
  }

  function openShareModal() {
    if (!state.lastCycleRes || !state.lastCycleState) return;
    trackEvent('metro_share', state.lastCycleRes.best?.name || 'share', {
      fare: state.lastCycleState.primaryNew,
    });
    lastShareKind = 'plan';
    renderActiveSharePoster();
  }

  function openCircleShareModal() {
    if (!state.circleStats || state.originId === null || !state.djk) return;
    const oSt = data.stations[state.originId];
    trackEvent('metro_circle_share', `${oSt.n}:${state.circleBudget}`, {
      reachable: state.circleStats.newReachableCount,
    });
    lastShareKind = 'circle';
    renderActiveSharePoster();
  }

  document.getElementById('share-close').addEventListener('click', () => {
    shareModal.hidden = true;
  });
  shareModal.addEventListener('click', (e) => {
    if (e.target === shareModal) shareModal.hidden = true;
  });
  shareNativeBtn?.addEventListener('click', async () => {
    if (!lastShareBlob) return;
    try {
      const file = new File([lastShareBlob], lastShareFilename || 'shanghai-metro-2026-plan.png', { type: 'image/png' });
      const shareTextUrl = getShareTargetUrl();
      await navigator.share({
        files: [file],
        title: lastShareKind === 'circle' ? '上海地铁通勤圈' : '2026上海地铁通勤省钱账单',
        text: `点开看同款上海地铁测算：${shareTextUrl}`,
      });
      trackEvent('metro_share_native', 'ok');
    } catch {}
  });
  shareCopyImgBtn?.addEventListener('click', async () => {
    if (!lastShareBlob) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': lastShareBlob })]);
      shareCopyImgBtn.textContent = '已复制图片，可直接 Ctrl+V 粘贴 ✓';
      trackEvent('metro_share_copy_img', 'ok');
      setTimeout(() => {
        shareCopyImgBtn.textContent = '📋 复制图片（可直接粘贴）';
      }, 2200);
    } catch {
      shareCopyImgBtn.textContent = '复制失败，请点下方下载';
      setTimeout(() => {
        shareCopyImgBtn.textContent = '📋 复制图片（可直接粘贴）';
      }, 2000);
    }
  });
  shareDownloadBtn?.addEventListener('click', () => {
    if (!lastShareDataUrl) return;
    const link = document.createElement('a');
    link.download = lastShareFilename || 'shanghai-metro-2026-plan.png';
    link.href = lastShareDataUrl;
    link.click();
  });

  // 地铁牛马群 & 意见反馈 / 票价纠错弹窗
  const fbModal = document.getElementById('feedback-modal');
  const fbTabs = document.querySelectorAll('#fb-modal-tabs [data-fb-tab]');
  const fbPaneGroup = document.getElementById('fb-pane-group');
  const fbPaneBug = document.getElementById('fb-pane-bug');
  const switchFbTab = (tab = 'group') => {
    fbTabs.forEach((btn) => btn.classList.toggle('active', btn.dataset.fbTab === tab));
    if (fbPaneGroup) fbPaneGroup.hidden = tab !== 'group';
    if (fbPaneBug) fbPaneBug.hidden = tab !== 'bug';
  };
  const openFb = (tab = 'group') => {
    switchFbTab(tab);
    prefillFeedbackName();
    if (fbModal) fbModal.hidden = false;
  };
  fbTabs.forEach((btn) => {
    btn.addEventListener('click', () => switchFbTab(btn.dataset.fbTab));
  });
  document.getElementById('btn-feedback-top')?.addEventListener('click', () => openFb('group'));
  document.getElementById('btn-feedback-foot')?.addEventListener('click', () => openFb('group'));
  document.getElementById('btn-banner-feedback')?.addEventListener('click', () => openFb('group'));
  document.addEventListener('click', (e) => {
    if (e.target.closest('#cp-join-group-btn')) openFb('group');
  });
  document.getElementById('feedback-close')?.addEventListener('click', () => {
    fbModal.hidden = true;
  });
  fbModal?.addEventListener('click', (e) => {
    if (e.target === fbModal) fbModal.hidden = true;
  });
  const bindCopy = (id, text, doneLabel) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.dataset.copyValue = text;
    btn.dataset.doneLabel = doneLabel;
    btn.dataset.origLabel = btn.textContent;
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard?.writeText(btn.dataset.copyValue || text);
        btn.textContent = btn.dataset.doneLabel || doneLabel;
        setTimeout(() => (btn.textContent = btn.dataset.origLabel || btn.textContent), 1800);
      } catch {}
    });
  };
  bindCopy('btn-copy-group-wx', 'TSuperman', '已复制微信号：TSuperman ✓');
  bindCopy('btn-copy-wx', 'TSuperman', '已复制：TSuperman ✓');
  bindCopy('btn-copy-mail', 'chaoking320@gmail.com', '已复制邮箱 ✓');

  // 在线留言板提交 -> CMS 客户留言接口（按 siteId 区分站点）
  const fbForm = document.getElementById('fb-inquiry-form');
  const fbContent = document.getElementById('fb-content');
  const fbName = document.getElementById('fb-name');
  const prefillFeedbackName = () => {
    if (!fbName || fbName.value.trim()) return;
    const st = getMetroMemberState();
    if (st && st.loggedIn && st.nickname) {
      fbName.value = String(st.nickname).trim();
    }
  };
  window.addEventListener('metro:member-changed', prefillFeedbackName);
  prefillFeedbackName();
  const fbContact = document.getElementById('fb-contact');
  const fbCaptchaQuestion = document.getElementById('fb-captcha-question');
  const fbCaptchaRefresh = document.getElementById('fb-captcha-refresh');
  const fbCaptchaAnswer = document.getElementById('fb-captcha-answer');
  const fbSubmitBtn = document.getElementById('fb-submit-btn');
  const fbStatus = document.getElementById('fb-submit-status');

  let currentCaptchaId = '';
  const loadCaptcha = async () => {
    if (!CMS_ENABLED) {
      if (fbCaptchaQuestion) fbCaptchaQuestion.textContent = '离线模式';
      return;
    }
    if (fbCaptchaQuestion) fbCaptchaQuestion.textContent = '加载中...';
    try {
      const res = await fetch('/api/cms/inquiry/captcha');
      const json = await res.json().catch(() => null);
      if (res.ok && json && json.code === 200 && json.data) {
        currentCaptchaId = json.data.captchaId || '';
        if (fbCaptchaQuestion) fbCaptchaQuestion.textContent = json.data.question || '刷新';
        if (fbCaptchaAnswer) fbCaptchaAnswer.value = '';
      } else if (fbCaptchaQuestion) {
        fbCaptchaQuestion.textContent = '点击刷新';
      }
    } catch {
      if (fbCaptchaQuestion) fbCaptchaQuestion.textContent = '点击刷新';
    }
  };
  fbCaptchaRefresh?.addEventListener('click', loadCaptcha);
  loadCaptcha();

  const showFbStatus = (text, tone = 'ok') => {
    if (!fbStatus) return;
    fbStatus.textContent = text;
    fbStatus.className = `fb-submit-status is-${tone}`;
    fbStatus.hidden = false;
  };

  fbForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!CMS_ENABLED) {
      showFbStatus('当前为纯前端静态模式，未连接后台服务，欢迎通过邮件或 GitHub Issues 反馈', 'err');
      return;
    }
    const content = fbContent?.value?.trim() || '';
    if (!content) {
      showFbStatus('请先填写留言或纠错内容', 'err');
      fbContent?.focus();
      return;
    }
    const captchaAnswer = fbCaptchaAnswer?.value?.trim() || '';
    if (!currentCaptchaId || !captchaAnswer) {
      showFbStatus('请先填写防刷算术验证码', 'err');
      fbCaptchaAnswer?.focus();
      return;
    }
    const st = getMetroMemberState();
    const name = fbName?.value?.trim() || (st && st.loggedIn && st.nickname ? String(st.nickname).trim() : '');
    const phone = fbContact?.value?.trim() || '';
    const siteId = window.location.hostname === 'metro.shanyiai.site'
      ? '1002'
      : String(window.__ZQ_SITE_ID || '1002');

    if (fbSubmitBtn) {
      fbSubmitBtn.disabled = true;
      fbSubmitBtn.textContent = '提交中...';
    }
    if (fbStatus) fbStatus.hidden = true;

    try {
      const res = await fetch('/api/cms/inquiry/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteId,
          name,
          phone,
          content,
          captchaId: currentCaptchaId,
          captchaAnswer,
        }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json && json.code === 200) {
        showFbStatus('已收到你的留言，感谢反馈！', 'ok');
        if (fbContent) fbContent.value = '';
        trackEvent('submit_feedback', 'inquiry_board', { siteId });
      } else {
        showFbStatus(json?.msg || '提交失败，请稍后重试或加群反馈', 'err');
      }
      loadCaptcha();
    } catch {
      showFbStatus('网络异常，暂时无法提交，请加群或发邮件反馈', 'err');
    } finally {
      if (fbSubmitBtn) {
        fbSubmitBtn.disabled = false;
        fbSubmitBtn.textContent = '提交留言';
      }
    }
  });

  const changelogModal = initChangelogModal({
    onOpenFeedback: (tab) => openFb(tab),
  });
  document.getElementById('btn-changelog-top')?.addEventListener('click', () => changelogModal.open('history'));
  document.getElementById('btn-changelog-foot')?.addEventListener('click', () => changelogModal.open('history'));
  document.getElementById('btn-thanks-strip')?.addEventListener('click', () => changelogModal.open('thanks'));
  document.getElementById('btn-thanks-foot')?.addEventListener('click', () => changelogModal.open('thanks'));

  // 初始化主站与 Beta 尝鲜版双向引导横幅 (Scheme 1)
  initBetaBanner();

  // 若 URL 显式指定了地图 Tab 或通勤圈参数，直接切换过去
  document.querySelectorAll('#radar-mode-switch .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.radar === state.radarMode);
  });

  recomputeAndRender({ syncFare: !preserveInitialFare });
  if (paramTab === 'map' || paramMode || paramBudget !== null) {
    switchTab('map');
  }
  suppressUrlSync = false;

  initNewYear2027();

  document.getElementById('btn-github-star-top')?.addEventListener('click', () => {
    trackEvent('metro_github_star', 'topbar');
  });

  // 初始化 CMS 访问统计探针 + 异步拉取后台运行时配置（每日通勤签 / 公告 / 热更新）
  const isMetroHost = window.location.hostname === 'metro.shanyiai.site';
  const defaultSiteId = isMetroHost
    ? '1002'
    : (window.location.hostname.endsWith('shanyiai.site') ? '2116467669538320386' : '1002');
  fetchRuntimeConfig('metro').then((runtime) => {
    const siteId = isMetroHost ? '1002' : (runtime?.siteId || defaultSiteId);
    initTracker(siteId);
    initMemberSync();
    if (!runtime || !runtime.enabled || !runtime.config) return;
    const cfg = runtime.config;
    // 顶部只挂紧急公告，每日通勤签下沉到 Tab 1 计算器结论区下方，避免遮挡 H5 首屏
    renderRuntimeBanners(
      document.getElementById('runtime-banner-mount'),
      cfg,
      document.getElementById('runtime-quote-mount')
    );
    changelogModal.applyRuntimeConfig?.(cfg);
    const pillTop = document.getElementById('btn-changelog-top');
    const latestVer = changelogModal.getLatestVersion?.() || '';
    if (pillTop && latestVer) {
      pillTop.innerHTML = `📋<span class="hide-mobile"> ${latestVer} 更新日志</span>`;
    } else if (pillTop && cfg.changelogPillText) {
      pillTop.textContent = cfg.changelogPillText;
    }
    if (cfg.contactWechat) {
      const wx = String(cfg.contactWechat).trim();
      const b1 = document.getElementById('btn-copy-group-wx');
      if (b1) {
        b1.dataset.copyValue = wx;
        b1.dataset.doneLabel = `已复制微信号：${wx} ✓`;
        b1.dataset.origLabel = `复制微信号：${wx}`;
        b1.textContent = b1.dataset.origLabel;
      }
      const b2 = document.getElementById('btn-copy-wx');
      if (b2) {
        b2.dataset.copyValue = wx;
        b2.dataset.doneLabel = `已复制：${wx} ✓`;
        b2.dataset.origLabel = `复制公众号名：${wx}`;
        b2.textContent = b2.dataset.origLabel;
      }
    }
    if (cfg.contactEmail) {
      const mail = String(cfg.contactEmail).trim();
      const b3 = document.getElementById('btn-copy-mail');
      if (b3) {
        b3.dataset.copyValue = mail;
        b3.dataset.doneLabel = '已复制邮箱 ✓';
        b3.dataset.origLabel = `复制邮箱：${mail}`;
        b3.textContent = b3.dataset.origLabel;
      }
    }
    if (cfg.groupQrUrl) {
      const gSlot = document.getElementById('group-qr-slot');
      const gFallback = document.getElementById('group-qr-fallback');
      if (gSlot) {
        const sep = cfg.groupQrUrl.includes('?') ? '&' : '?';
        const freshQrUrl = `${cfg.groupQrUrl}${sep}v=${Math.floor(Date.now() / 3600000)}`;
        gSlot.innerHTML = `<img src="${freshQrUrl}" alt="上海地铁牛马群二维码" class="feedback-qr-img fb-qr-img-group" />`;
      }
      if (gFallback) gFallback.hidden = true;
    }
    if (cfg.feedbackQrUrl) {
      const qrSlot = document.getElementById('feedback-qr-slot');
      const fFallback = document.getElementById('feedback-qr-fallback');
      if (qrSlot) {
        qrSlot.innerHTML = `<img src="${cfg.feedbackQrUrl}" alt="意见反馈二维码" class="feedback-qr-img" />`;
      }
      if (fFallback) fFallback.hidden = true;
    }
    if (cfg.extraHolidays || cfg.extraAdjustWorkdays) {
      mergeRuntimeCalendarOverrides(cfg);
      suppressUrlSync = true;
      cyclePlanner.render?.();
      suppressUrlSync = false;
    }
    if (cfg.fareOverrides && typeof cfg.fareOverrides === 'object') {
      router.setOverrides(cfg.fareOverrides);
      state.fareOverrides = cfg.fareOverrides;
      if (state.originId !== null) {
        suppressUrlSync = true;
        recomputeAndRender({ syncFare: !preserveInitialFare });
        suppressUrlSync = false;
      }
    }
  });
}

bootstrap();
