/**
 * CMS 访问统计探针与自定义事件上报
 * - 自动加载同源 `/api/cms/track/probe.js`，记录 PV 与停留时长
 * - 业务关键动作（选票价/选起止站/切Tab/生成分享卡片）通过 sendBeacon 上报至 `/api/cms/track/event`
 */

const VISITOR_KEY = '_zq_vid';
const SESSION_KEY = '_zq_sid';

function getOrCreateId(storage, key) {
  try {
    let val = storage.getItem(key);
    if (!val) {
      val = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      storage.setItem(key, val);
    }
    return val;
  } catch {
    return `anon_${Date.now().toString(36)}`;
  }
}

import { CMS_ENABLED } from './runtimeConfig.js';

let initialized = false;
let currentSiteId = '1002';

export function initTracker(siteId = '1002') {
  if (!CMS_ENABLED) return;
  currentSiteId = String(siteId || '1002');
  window.__ZQ_SITE_ID = currentSiteId;
  if (initialized) return;
  initialized = true;

  try {
    const existing = document.querySelector('script[src*="/api/cms/track/probe.js"]');
    if (!existing) {
      const s = document.createElement('script');
      s.async = true;
      s.src = '/api/cms/track/probe.js';
      s.setAttribute('data-site-id', currentSiteId);
      document.head.appendChild(s);
    }
  } catch {}
}

export function trackEvent(eventType, eventTarget, extraData = {}) {
  if (!CMS_ENABLED) return;
  try {
    const payload = JSON.stringify({
      siteId: String(window.__ZQ_SITE_ID || currentSiteId),
      visitorId: getOrCreateId(localStorage, VISITOR_KEY),
      sessionId: getOrCreateId(sessionStorage, SESSION_KEY),
      eventType: String(eventType || 'custom'),
      eventTarget: String(eventTarget || ''),
      pageUrl: window.location.href,
      pageTitle: document.title,
      referrer: document.referrer || '',
      extraData: typeof extraData === 'string' ? extraData : JSON.stringify(extraData || {}),
    });

    if (navigator.sendBeacon) {
      const ok = navigator.sendBeacon(
        '/api/cms/track/event',
        new Blob([payload], { type: 'application/json' })
      );
      if (ok) return;
    }

    fetch('/api/cms/track/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {}
}

const reportedQueries = new Set();

/**
 * 异步影子对账上报：将真实用户查询的起止站与算法测算结果上报到对账审计管道
 */
export function reportAuditQuery(origin, dest, oldFare, newFare, km) {
  if (!CMS_ENABLED) return;
  try {
    const key = `${origin}->${dest}`;
    if (reportedQueries.has(key)) return;
    reportedQueries.add(key);

    const payload = JSON.stringify({
      origin,
      dest,
      calculatedOld: oldFare,
      calculatedNew: newFare,
      km: Number(km.toFixed(2)),
      timestamp: Date.now(),
    });

    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/metro/audit-query', new Blob([payload], { type: 'application/json' }));
    } else {
      fetch('/api/metro/audit-query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {}
}
