/**
 * CMS 后台运行时配置拉取与渲染（每日通勤签、定时公告、反馈二维码、节假日/票价热更新）
 * - 严格使用同源相对路径 `/api/cms/tool-config/public/metro`，确保本地与生产互不串台
 * - 3 秒超时优雅降级，离线或无后台时不影响纯前端计算功能
 */

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTodayKey() {
  const dt = new Date();
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isNoticeInWindow(notice) {
  if (!notice || !notice.enabled || !notice.text) return false;
  const now = Date.now();
  if (notice.startAt) {
    const t = Date.parse(String(notice.startAt).replace(' ', 'T'));
    if (!Number.isNaN(t) && now < t) return false;
  }
  if (notice.endAt) {
    const t = Date.parse(String(notice.endAt).replace(' ', 'T'));
    if (!Number.isNaN(t) && now > t) return false;
  }
  return true;
}

export const CMS_ENABLED = typeof window !== 'undefined'
  && /^(metro\.shanyiai\.site|shanyiai\.site|127\.0\.0\.1|localhost)$/.test(window.location.hostname);

export async function fetchRuntimeConfig(slug = 'metro') {
  if (!CMS_ENABLED) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`/api/cms/tool-config/public/${encodeURIComponent(slug)}`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    const payload = json?.data || null;
    if (!payload) return null;
    return {
      siteId: payload.siteId ? String(payload.siteId) : null,
      enabled: payload.enabled !== false,
      config: payload.config || {},
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function renderRuntimeBanners(mountEl, config, quoteMountEl = null) {
  if (!config || typeof config !== 'object') {
    if (mountEl) mountEl.innerHTML = '';
    if (quoteMountEl) quoteMountEl.innerHTML = '';
    return;
  }

  const noticeParts = [];
  const quoteParts = [];
  const todayKey = getTodayKey();

  // 1. 定时公告条（仅顶部 mountEl）
  if (isNoticeInWindow(config.notice)) {
    const level = ['info', 'success', 'warning'].includes(config.notice.level) ? config.notice.level : 'info';
    noticeParts.push(`
      <div class="runtime-notice ${level}" id="runtime-notice-bar" role="status">
        <span class="runtime-notice-badge">${level === 'warning' ? '提醒' : level === 'success' ? '更新' : '公告'}</span>
        <span class="runtime-notice-text">${escapeHtml(config.notice.text)}</span>
        <button type="button" class="runtime-close-btn" id="runtime-notice-close" title="关闭公告">×</button>
      </div>
    `);
  }

  // 2. 每日通勤签卡片（优先挂在底部 quoteMountEl，避免遮挡 H5 首屏）
  const quotes = Array.isArray(config.dailyQuotes)
    ? config.dailyQuotes.map((q) => String(q || '').trim()).filter(Boolean)
    : [];
  const dismissedToday = sessionStorage.getItem('sh_metro_quote_dismissed') === todayKey;

  let quoteIdx = Math.floor(Date.now() / 86400000) % Math.max(1, quotes.length);
  const savedIdx = sessionStorage.getItem('sh_metro_quote_idx');
  if (savedIdx !== null && quotes.length > 0) {
    const n = Number(savedIdx);
    if (!Number.isNaN(n) && n >= 0 && n < quotes.length) quoteIdx = n;
  }

  if (config.dailyQuoteEnabled && quotes.length > 0 && !dismissedToday) {
    const title = escapeHtml(config.dailyQuoteTitle || '今日通勤签');
    quoteParts.push(`
      <div class="daily-quote-card" id="daily-quote-card">
        <div class="daily-quote-left">
          <span class="daily-quote-tag">✨ ${title}</span>
          <span class="daily-quote-text" id="daily-quote-text">${escapeHtml(quotes[quoteIdx])}</span>
        </div>
        <div class="daily-quote-actions">
          ${
            quotes.length > 1
              ? '<button type="button" class="daily-quote-next" id="daily-quote-next" title="换一句">换一句 ↻</button>'
              : ''
          }
          <button type="button" class="runtime-close-btn" id="daily-quote-close" title="今日不再显示">×</button>
        </div>
      </div>
    `);
  }

  const targetQuoteEl = quoteMountEl || mountEl;
  if (mountEl) {
    mountEl.innerHTML = quoteMountEl ? noticeParts.join('') : [...noticeParts, ...quoteParts].join('');
  }
  if (quoteMountEl) {
    quoteMountEl.innerHTML = quoteParts.join('');
  }

  const noticeClose = mountEl?.querySelector('#runtime-notice-close');
  if (noticeClose) {
    noticeClose.addEventListener('click', () => {
      mountEl.querySelector('#runtime-notice-bar')?.remove();
    });
  }

  const quoteNext = targetQuoteEl?.querySelector('#daily-quote-next');
  if (quoteNext && quotes.length > 1) {
    quoteNext.addEventListener('click', () => {
      quoteIdx = (quoteIdx + 1) % quotes.length;
      sessionStorage.setItem('sh_metro_quote_idx', String(quoteIdx));
      const textEl = targetQuoteEl.querySelector('#daily-quote-text');
      if (textEl) textEl.textContent = quotes[quoteIdx];
    });
  }

  const quoteClose = targetQuoteEl?.querySelector('#daily-quote-close');
  if (quoteClose) {
    quoteClose.addEventListener('click', () => {
      sessionStorage.setItem('sh_metro_quote_dismissed', todayKey);
      targetQuoteEl.querySelector('#daily-quote-card')?.remove();
    });
  }

  // 3. 反馈二维码动态替换（若后台配置了 URL）
  if (config.feedbackQrUrl) {
    const qrSlot = document.getElementById('feedback-qr-slot');
    if (qrSlot) {
      qrSlot.innerHTML = `<img src="${escapeHtml(config.feedbackQrUrl)}" alt="意见反馈二维码" style="max-width:180px;border-radius:10px;border:1px solid #e2e8f0" />`;
    }
  }
}
