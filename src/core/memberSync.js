/**
 * 上海地铁 2026 计算器 —— 高质感双栏微信登录与云同步 (appKey='metro')
 * - 支持后台 3 档动态开关（off/gray/all）与 ?sy_gray=<token> 跨子域灰度暗号
 * - 原生 Metro 清爽白蓝风格 + 左右双栏权益引导 + 无虚线纯白浮卡二维码 + 6 格自动提交 OTP
 */

import { CMS_ENABLED } from './runtimeConfig.js';

const API = '/api/cms/member/public';
const STORAGE_KEY = 'sh_metro_2026_prefs';
const PROFILES_STORAGE_KEY = 'sh_metro_2026_saved_profiles';
const MAX_SYNC_PROFILES = 4;

let memberState = {
  enabled: false,
  loggedIn: false,
  nickname: '',
  points: 0,
  wxName: 'T superman',
  wxQrUrl: 'https://shanyiai.site/api/cms/assets/shanyi-linear/wx-mp-qr.jpg',
};
let pushTimer = null;
let syncing = false;
let modalEl = null;
let popoverEl = null;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function notifyMemberChanged() {
  try {
    window.dispatchEvent(new CustomEvent('metro:member-changed', { detail: { ...memberState } }));
  } catch {}
}

export function getMetroMemberState() {
  return { ...memberState };
}

function normalizeQrUrl(url) {
  const fallback = 'https://shanyiai.site/api/cms/assets/shanyi-linear/wx-mp-qr.jpg';
  if (!url) return fallback;
  if (url.startsWith('/api/cms/assets/')) return 'https://shanyiai.site' + url;
  return url;
}

function injectStyles() {
  if (document.getElementById('metro-member-styles')) return;
  const style = document.createElement('style');
  style.id = 'metro-member-styles';
  style.textContent = `
    .mm-wrap{position:relative;display:inline-flex;align-items:center;}
    .mm-btn{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:999px;border:1px solid rgba(15,23,42,.15);background:rgba(255,255,255,.94);color:#0f172a;font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap;transition:all .16s ease;}
    .mm-btn:hover{border-color:#2563eb;color:#1d4ed8;}
    .mm-dot{width:6px;height:6px;border-radius:50%;background:#16a34a;flex:none;}
    .mm-pop{position:absolute;right:0;top:calc(100% + 8px);width:268px;border-radius:16px;padding:14px;background:radial-gradient(120% 80% at 100% 0%,rgba(37,99,235,.07),rgba(255,255,255,.98) 58%),#fff;border:1px solid rgba(15,23,42,.12);box-shadow:0 18px 44px rgba(15,23,42,.16),0 0 0 1px rgba(255,255,255,.8) inset;color:#0f172a;display:none;z-index:9999;}
    .mm-pop.open{display:block;animation:mmFade .16s ease;}
    .mm-tier{display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;font-size:10.5px;font-weight:600;background:rgba(37,99,235,.1);color:#1d4ed8;border:1px solid rgba(37,99,235,.22);}
    .mm-pts-pill{display:inline-flex;align-items:center;gap:3px;padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:700;background:rgba(217,119,6,.1);color:#b45309;border:1px solid rgba(217,119,6,.28);}
    .mm-hint{font-size:11.5px;line-height:1.45;color:#475569;background:#f8fafc;border-left:2px solid #2563eb;padding:7px 9px;border-radius:8px;margin-top:9px;}
    .mm-link{font-size:12px;color:#2563eb;font-weight:600;text-decoration:none;display:inline-flex;align-items:center;}
    .mm-link:hover{text-decoration:underline;}
    .mm-mask{position:fixed;inset:0;background:rgba(15,23,42,.52);backdrop-filter:blur(7px);display:none;align-items:center;justify-content:center;padding:18px;z-index:10050;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;}
    .mm-mask.open{display:flex;animation:mmFade .18s ease;}
    .mm-card{width:100%;max-width:570px;display:grid;grid-template-columns:1.05fr 1fr;border-radius:20px;overflow:hidden;background:#fff;color:#0f172a;box-shadow:0 28px 80px rgba(15,23,42,.28);}
    .mm-left{padding:28px 24px;background:linear-gradient(155deg,#f8fafc 0%,#eff6ff 100%);border-right:1px solid rgba(15,23,42,.06);display:flex;flex-direction:column;justify-content:space-between;}
    .mm-brand{display:flex;align-items:center;gap:8px;margin-bottom:14px;font-size:13.5px;font-weight:700;color:#1e3a8a;}
    .mm-logo{width:26px;height:26px;border-radius:7px;background:#2563eb;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;}
    .mm-ltitle{margin:0 0 6px;font-size:18px;font-weight:700;color:#0f172a;}
    .mm-lsub{margin:0 0 18px;font-size:12.5px;color:#475569;line-height:1.5;}
    .mm-bitem{display:flex;gap:10px;align-items:flex-start;margin-bottom:14px;}
    .mm-bico{width:28px;height:28px;border-radius:8px;background:rgba(37,99,235,.1);color:#2563eb;flex:none;display:inline-flex;align-items:center;justify-content:center;font-size:14px;}
    .mm-bt{font-size:13px;font-weight:600;color:#0f172a;}
    .mm-bd{font-size:11.5px;color:#64748b;margin-top:2px;line-height:1.4;}
    .mm-lfoot{font-size:11px;color:#64748b;margin-top:6px;}
    .mm-right{padding:26px 24px;display:flex;flex-direction:column;align-items:center;justify-content:center;position:relative;}
    .mm-close{position:absolute;right:12px;top:12px;width:28px;height:28px;border-radius:50%;border:none;background:rgba(15,23,42,.08);color:#475569;cursor:pointer;font-size:16px;line-height:1;}
    .mm-qr-card{width:150px;height:150px;padding:8px;border-radius:14px;background:#fff;box-shadow:0 10px 28px rgba(15,23,42,.1);display:flex;align-items:center;justify-content:center;margin-bottom:12px;box-sizing:border-box;}
    .mm-qr-card img{width:100%;height:100%;object-fit:contain;border-radius:8px;display:block;}
    .mm-steps{font-size:12px;line-height:1.7;text-align:center;color:#475569;margin-bottom:14px;}
    .mm-steps b{color:#2563eb;}
    .mm-otp{display:flex;gap:6px;justify-content:center;margin-bottom:10px;}
    .mm-otp input{width:34px;height:42px;border-radius:9px;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;text-align:center;font-size:17px;font-weight:700;outline:none;padding:0;transition:all .14s;}
    .mm-otp input:focus{border-color:#2563eb;background:#fff;box-shadow:0 0 0 3px rgba(37,99,235,.16);}
    .mm-primary{width:100%;height:38px;border-radius:10px;border:none;background:#2563eb;color:#fff;font-size:13px;font-weight:600;cursor:pointer;}
    .mm-primary:hover{background:#1d4ed8;}
    .mm-primary:disabled{opacity:.55;cursor:not-allowed;}
    .mm-ghost{height:30px;padding:0 10px;border-radius:8px;border:1px solid rgba(15,23,42,.18);background:#fff;color:#334155;font-size:12px;cursor:pointer;}
    .mm-msg{margin-top:9px;font-size:12px;min-height:16px;color:#dc2626;text-align:center;}
    .mm-msg.ok{color:#16a34a;}
    .mm-sync-hint{font-size:11px;color:#15803d;background:#f0fdf4;border:1px solid #bbf7d0;padding:2px 7px;border-radius:999px;margin-top:6px;display:inline-block;}
    @media (max-width:600px){.mm-card{grid-template-columns:1fr;max-width:360px;}.mm-left{padding:18px 20px;}.mm-bitem{margin-bottom:9px;}.mm-right{padding:18px 20px 22px;}}
    @keyframes mmFade{from{opacity:0;transform:translateY(5px);}to{opacity:1;transform:translateY(0);}}
  `;
  document.head.appendChild(style);
}

async function apiFetch(path, opts = {}) {
  const res = await fetch(API + path, {
    credentials: 'include',
    headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
    ...opts,
  });
  return res.json().catch(() => ({ code: res.status, message: '请求失败' }));
}

async function handleGrayQueryParam() {
  try {
    const params = new URLSearchParams(window.location.search || '');
    const token = params.get('sy_gray');
    if (!token) return;
    params.delete('sy_gray');
    const nextSearch = params.toString();
    window.history.replaceState({}, document.title, window.location.pathname + (nextSearch ? '?' + nextSearch : '') + window.location.hash);
    await apiFetch('/gray', { method: 'POST', body: JSON.stringify({ token }) }).catch(() => {});
  } catch {}
}

function readLocalPrefs() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {}; } catch { return {}; }
}

function writeLocalPrefs(obj) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(obj)); } catch {}
}

function readLocalProfiles() {
  try {
    const arr = JSON.parse(localStorage.getItem(PROFILES_STORAGE_KEY) || '[]');
    return Array.isArray(arr) ? arr.filter((x) => x && typeof x === 'object' && x.id && x.prefs) : [];
  } catch {
    return [];
  }
}

function writeLocalProfiles(list) {
  try {
    localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(Array.isArray(list) ? list : []));
  } catch {}
}

function mergeProfiles(localList, remoteList) {
  const byId = new Map();
  for (const item of [...(Array.isArray(localList) ? localList : []), ...(Array.isArray(remoteList) ? remoteList : [])]) {
    if (!item || !item.id || !item.prefs) continue;
    const prev = byId.get(item.id);
    if (!prev || Number(item.savedAt || 0) >= Number(prev.savedAt || 0)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => Number(b.savedAt || 0) - Number(a.savedAt || 0))
    .slice(0, MAX_SYNC_PROFILES);
}

function notifyProfilesSynced(list) {
  try {
    window.dispatchEvent(new CustomEvent('metro:profiles-synced', { detail: list }));
  } catch {}
}

function getOtpBoxes() {
  return modalEl ? Array.from(modalEl.querySelectorAll('.mm-otp input')) : [];
}

function getOtpValue() {
  return getOtpBoxes().map((el) => (el.value || '').trim()).join('');
}

function ensureModal() {
  if (modalEl) return modalEl;
  modalEl = document.createElement('div');
  modalEl.className = 'mm-mask';
  modalEl.innerHTML = `
    <div class="mm-card" role="dialog" aria-modal="true" aria-label="关注公众号解锁通勤同步">
      <div class="mm-left">
        <div>
          <div class="mm-brand"><span class="mm-logo">M</span><span>上海地铁 2026 票价助手</span></div>
          <h3 class="mm-ltitle">同步你的专属通勤账本</h3>
          <p class="mm-lsub">电脑算完方案，手机出门随时看</p>
          <div class="mm-bitem"><span class="mm-bico">☁</span><div><div class="mm-bt">多端保存起终点与周期</div><div class="mm-bd">换设备不用重新选站与输入频次</div></div></div>
          <div class="mm-bitem"><span class="mm-bico">📅</span><div><div class="mm-bt">余卡 / 满 90 元进度留存</div><div class="mm-bd">跨设备随时核对开卡与续购节奏</div></div></div>
          <div class="mm-bitem"><span class="mm-bico">✨</span><div><div class="mm-bt">全站通用 · 90 天自动续期</div><div class="mm-bd">打通工作日历、排版工坊与游艺榜</div></div></div>
        </div>
        <div class="mm-lfoot">免费无广告 · 数据仅归你本人所有</div>
      </div>
      <div class="mm-right">
        <button type="button" class="mm-close" data-act="close">&times;</button>
        <div class="mm-qr-card" id="mmQrBox"></div>
        <div class="mm-steps">微信扫码关注「<b id="mmWxName">T superman</b>」<br/>回复「<b>登录</b>」获取 6 位验证码</div>
        <div class="mm-otp">${'<input type="text" inputmode="numeric" maxlength="1" />'.repeat(6)}</div>
        <button type="button" class="mm-primary" id="mmLoginSubmit">验证登录</button>
        <div class="mm-msg" id="mmMsg"></div>
      </div>
    </div>
  `;
  document.body.appendChild(modalEl);
  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl || e.target.getAttribute('data-act') === 'close') {
      modalEl.classList.remove('open');
    }
  });
  const boxes = getOtpBoxes();
  boxes.forEach((inp, idx) => {
    inp.addEventListener('input', () => {
      const digits = (inp.value || '').replace(/\D/g, '');
      if (!digits) { inp.value = ''; return; }
      if (digits.length > 1) {
        for (let j = 0; j < 6 && j < digits.length; j++) boxes[j].value = digits[j];
        boxes[Math.min(digits.length, 5)].focus();
      } else {
        inp.value = digits;
        if (idx < 5) boxes[idx + 1].focus();
      }
      if (/^\d{6}$/.test(getOtpValue())) submitLogin();
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !inp.value && idx > 0) boxes[idx - 1].focus();
      else if (e.key === 'Enter') submitLogin();
    });
    inp.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
      for (let j = 0; j < text.length; j++) boxes[j].value = text[j];
      if (text.length) boxes[Math.min(text.length - 1, 5)].focus();
      if (text.length === 6) submitLogin();
    });
  });
  modalEl.querySelector('#mmLoginSubmit').addEventListener('click', submitLogin);
  return modalEl;
}

async function submitLogin() {
  const btn = modalEl.querySelector('#mmLoginSubmit');
  const msg = modalEl.querySelector('#mmMsg');
  const code = getOtpValue();
  if (!/^\d{6}$/.test(code)) {
    msg.className = 'mm-msg';
    msg.textContent = '请输入 6 位数字验证码';
    return;
  }
  btn.disabled = true;
  btn.textContent = '验证中…';
  try {
    const res = await apiFetch('/wx-login', { method: 'POST', body: JSON.stringify({ code }) });
    if (res && res.code === 200 && res.data) {
      memberState = { ...memberState, ...res.data, enabled: true };
      notifyMemberChanged();
      msg.className = 'mm-msg ok';
      msg.textContent = '验证成功，正在同步…';
      renderMount();
      await pullAndMerge();
      setTimeout(() => modalEl.classList.remove('open'), 420);
    } else {
      msg.className = 'mm-msg';
      msg.textContent = (res && (res.msg || res.message)) || '验证码无效或已过期';
      getOtpBoxes().forEach((el) => { el.value = ''; });
      getOtpBoxes()[0]?.focus();
    }
  } catch {
    msg.className = 'mm-msg';
    msg.textContent = '网络异常，请稍后重试';
  } finally {
    btn.disabled = false;
    btn.textContent = '验证登录';
  }
}

async function pullAndMerge() {
  if (!memberState.loggedIn || syncing) return;
  syncing = true;
  try {
    const res = await apiFetch('/sync/metro');
    const localPrefs = readLocalPrefs();
    const localProfiles = readLocalProfiles();
    let merged = localPrefs;
    let mergedProfiles = localProfiles;
    let shouldReload = false;

    if (res && res.code === 200 && res.data && res.data.exists && res.data.payloadJson) {
      const remote = JSON.parse(res.data.payloadJson);
      const localTs = Number(localPrefs._updatedAt || 0);
      const remoteTs = Number(remote._updatedAt || res.data.clientUpdatedAt || 0);
      if (Array.isArray(remote._savedProfiles)) {
        mergedProfiles = mergeProfiles(localProfiles, remote._savedProfiles);
        writeLocalProfiles(mergedProfiles);
        notifyProfilesSynced(mergedProfiles);
      }
      if (remoteTs > localTs) {
        merged = { ...localPrefs, ...remote, _updatedAt: remoteTs };
        delete merged._savedProfiles;
        writeLocalPrefs(merged);
        if (localPrefs.from !== remote.from || localPrefs.to !== remote.to || localPrefs.daysPerWeek !== remote.daysPerWeek) {
          shouldReload = true;
        }
      }
    }
    const pushPayload = {
      ...merged,
      _savedProfiles: mergedProfiles,
      _updatedAt: Number(merged._updatedAt || Date.now()),
    };
    await apiFetch('/sync/metro', {
      method: 'PUT',
      body: JSON.stringify({ payloadJson: JSON.stringify(pushPayload), clientUpdatedAt: pushPayload._updatedAt }),
    });
    if (shouldReload) window.location.reload();
  } catch {} finally {
    syncing = false;
  }
}

export function scheduleMetroCloudPush(prefs) {
  if (!CMS_ENABLED || !memberState.loggedIn || syncing) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    const localClean = { ...prefs, _updatedAt: Date.now() };
    writeLocalPrefs(localClean);
    const payload = { ...localClean, _savedProfiles: readLocalProfiles() };
    apiFetch('/sync/metro', {
      method: 'PUT',
      body: JSON.stringify({ payloadJson: JSON.stringify(payload), clientUpdatedAt: payload._updatedAt }),
    }).catch(() => {});
  }, 2200);
}

export function scheduleMetroProfilesPush(profiles) {
  if (!CMS_ENABLED || !memberState.loggedIn || syncing) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    const now = Date.now();
    const localPrefs = readLocalPrefs();
    const safeList = Array.isArray(profiles) ? profiles.slice(0, MAX_SYNC_PROFILES) : readLocalProfiles();
    const payload = { ...localPrefs, _savedProfiles: safeList, _updatedAt: now };
    writeLocalPrefs({ ...localPrefs, _updatedAt: now });
    apiFetch('/sync/metro', {
      method: 'PUT',
      body: JSON.stringify({ payloadJson: JSON.stringify(payload), clientUpdatedAt: now }),
    }).catch(() => {});
  }, 800);
}

export function openMetroLoginModal() {
  if (!CMS_ENABLED || !memberState.enabled) return;
  openLoginModal();
}

function openLoginModal() {
  ensureModal();
  const name = memberState.wxName || 'T superman';
  modalEl.querySelector('#mmWxName').textContent = name;
  const qrBox = modalEl.querySelector('#mmQrBox');
  const qrSrc = normalizeQrUrl(memberState.wxQrUrl);
  qrBox.innerHTML = `<img src="${esc(qrSrc)}" alt="${esc(name)}" />`;
  modalEl.querySelector('#mmMsg').textContent = '';
  modalEl.classList.add('open');
  setTimeout(() => getOtpBoxes()[0]?.focus(), 80);
}

function renderMount() {
  const mount = document.getElementById('metroMemberMount');
  if (!mount) return;
  if (!memberState.enabled) {
    mount.innerHTML = '';
    popoverEl = null;
    return;
  }
  if (!memberState.loggedIn) {
    mount.innerHTML = `<div class="mm-wrap"><button type="button" class="mm-btn" id="mmOpenBtn">登录</button></div>`;
    mount.querySelector('#mmOpenBtn').addEventListener('click', openLoginModal);
    popoverEl = null;
    return;
  }

  mount.innerHTML = `
    <div class="mm-wrap">
      <button type="button" class="mm-btn" id="mmProfileBtn">
        <span class="mm-dot"></span>
        <span>${esc((memberState.nickname || '已登录').slice(0, 8))}</span>
      </button>
      <div class="mm-pop" id="mmPop">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <div style="display:flex;align-items:center;gap:6px;min-width:0;">
            <b style="font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(memberState.nickname || '会员')}</b>
            <span class="mm-tier">${esc(memberState.tierLabel || '公众号会员')}</span>
          </div>
          <span class="mm-pts-pill">★ ${memberState.points || 0}</span>
        </div>
        <div class="mm-hint">电脑与手机自动同步参数与常用方案（不登录亦可永久免费使用）</div>
        <div class="mm-sync-hint">● 已开启多端云同步</div>
        <div style="display:flex;align-items:center;gap:8px;margin-top:11px;">
          <button type="button" class="mm-ghost" id="mmSyncNow">立即同步</button>
          <a href="https://shanyiai.site/member" target="_blank" rel="noopener" class="mm-link">会员中心 →</a>
          <button type="button" class="mm-ghost" id="mmLogout" style="margin-left:auto;">退出</button>
        </div>
      </div>
    </div>
  `;
  popoverEl = mount.querySelector('#mmPop');
  mount.querySelector('#mmProfileBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    popoverEl.classList.toggle('open');
  });
  popoverEl.addEventListener('click', (e) => e.stopPropagation());
  mount.querySelector('#mmSyncNow').addEventListener('click', () => {
    pullAndMerge();
    popoverEl.classList.remove('open');
  });
  mount.querySelector('#mmLogout').addEventListener('click', async () => {
    await apiFetch('/logout', { method: 'POST' });
    memberState = { ...memberState, loggedIn: false, nickname: '', points: 0 };
    notifyMemberChanged();
    renderMount();
  });
}

document.addEventListener('click', () => {
  if (popoverEl) popoverEl.classList.remove('open');
});

export async function initMemberSync() {
  if (!CMS_ENABLED) return;
  injectStyles();
  await handleGrayQueryParam();
  renderMount();
  try {
    const res = await apiFetch('/me');
    if (res && res.code === 200 && res.data) {
      memberState = {
        ...memberState,
        ...res.data,
        enabled: res.data.enabled !== false,
        wxQrUrl: normalizeQrUrl(res.data.wxQrUrl || memberState.wxQrUrl),
      };
      notifyMemberChanged();
      renderMount();
      if (memberState.enabled && memberState.loggedIn) {
        await pullAndMerge();
      }
    }
  } catch {
    // 后端未开启时静默降级
  }
}
