/**
 * 2027 新年彩蛋：「陆家嘴夜空 · 上海地铁跨年特快」
 * - 零第三方依赖，纯原生 Canvas 2D + SVG 天际线
 * - 自动窗口期：2026-12-31 18:00 ~ 2027-01-03 23:59（北京时间），首次打开自动播放 1 次
 * - 支持 URL 参数 ?ny=2027 强制预览（每次打开都会触发）
 * - 支持点击夜空任意位置手动放烟花
 * - 尊重 prefers-reduced-motion
 */

const NY_SEEN_KEY = 'sh_metro_2027_wish_seen';
const WINDOW_START = new Date('2026-12-31T18:00:00+08:00').getTime();
const MIDNIGHT_2027 = new Date('2027-01-01T00:00:00+08:00').getTime();
const WINDOW_END = new Date('2027-01-03T23:59:59+08:00').getTime();

// 上海地铁经典线路色 × 香槟金高光组合
const PALETTES = [
  { outer: '#ff3b5c', inner: '#ffe5a3', glow: 'rgba(255,59,92,0.34)' },   // 1号线红 × 香槟金
  { outer: '#9fe82e', inner: '#f8fafc', glow: 'rgba(130,200,16,0.30)' },  // 2号线绿 × 银白
  { outer: '#ffd43b', inner: '#fff7ed', glow: 'rgba(255,212,59,0.36)' },  // 3号线金 × 暖白
  { outer: '#a78bfa', inner: '#fde68a', glow: 'rgba(167,139,250,0.34)' }, // 4号线紫 × 暖金
  { outer: '#38bdf8', inner: '#e0f2fe', glow: 'rgba(56,189,248,0.34)' },  // 9号线蓝 × 冰白
  { outer: '#fb7185', inner: '#fef08a', glow: 'rgba(251,113,133,0.32)' }, // 13号线粉 × 星金
];

function isInWindow(now = Date.now()) {
  return now >= WINDOW_START && now <= WINDOW_END;
}

function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function formatCountdown(msLeft) {
  const totalSec = Math.max(0, Math.floor(msLeft / 1000));
  const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function pickPalette(seed) {
  return PALETTES[Math.abs(seed) % PALETTES.length];
}

export function initNewYear2027() {
  const params = new URLSearchParams(window.location.search);
  const forced = params.get('ny') === '2027';
  const inWin = isInWindow();

  const pillBtn = document.getElementById('btn-ny2027');
  if (!inWin && !forced) {
    if (pillBtn) pillBtn.hidden = true;
    return;
  }
  if (pillBtn) pillBtn.hidden = false;

  let overlayEl = null;
  let canvasEl = null;
  let ctx = null;
  let rafId = 0;
  let rockets = [];
  let sparks = [];
  let flashes = [];
  let stars = [];
  let active = false;
  let timers = [];
  let clockTimer = null;
  let autoLoopTimer = null;
  let seq = 0;

  const schedule = (fn, delay) => {
    const id = setTimeout(fn, delay);
    timers.push(id);
    return id;
  };

  const clearAllTimers = () => {
    timers.forEach((id) => clearTimeout(id));
    timers = [];
    if (clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
    if (autoLoopTimer) {
      clearInterval(autoLoopTimer);
      autoLoopTimer = null;
    }
  };

  const seedStars = (w, h) => {
    stars = Array.from({ length: 68 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h * 0.72,
      r: 0.6 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
      speed: 0.015 + Math.random() * 0.025,
    }));
  };

  const resizeCanvas = () => {
    if (!canvasEl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvasEl.width = Math.round(w * dpr);
    canvasEl.height = Math.round(h * dpr);
    canvasEl.style.width = `${w}px`;
    canvasEl.style.height = `${h}px`;
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    seedStars(w, h);
  };

  const spawnBurst = (x, y, palette) => {
    flashes.push({ x, y, r: 10, maxR: 150 + Math.random() * 60, alpha: 0.72, color: palette.glow });

    const isWillow = Math.random() < 0.32;
    const outerCount = isWillow ? 52 : 68;

    // 外层菊花/垂柳拖尾
    for (let i = 0; i < outerCount; i++) {
      const angle = (Math.PI * 2 * i) / outerCount + (Math.random() - 0.5) * 0.14;
      const baseSpeed = isWillow ? 2.1 + Math.random() * 2.2 : 2.6 + Math.random() * 3.4;
      sparks.push({
        x,
        y,
        vx: Math.cos(angle) * baseSpeed,
        vy: Math.sin(angle) * baseSpeed,
        drag: isWillow ? 0.968 : 0.958,
        gravity: isWillow ? 0.072 : 0.052,
        alpha: 1,
        decay: isWillow ? 0.0085 + Math.random() * 0.006 : 0.012 + Math.random() * 0.008,
        size: 1.5 + Math.random() * 1.4,
        color: isWillow ? '#fde68a' : palette.outer,
        twinkle: Math.random() < 0.45,
        trail: [],
      });
    }

    // 内层香槟金/银白芯环
    const innerCount = 24;
    for (let i = 0; i < innerCount; i++) {
      const angle = (Math.PI * 2 * i) / innerCount + (Math.random() - 0.5) * 0.2;
      const speed = 1.0 + Math.random() * 1.4;
      sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        drag: 0.95,
        gravity: 0.04,
        alpha: 1,
        decay: 0.018 + Math.random() * 0.01,
        size: 1.4 + Math.random() * 1.0,
        color: palette.inner,
        twinkle: true,
        trail: [],
      });
    }
  };

  const launchRocket = (targetX, targetY, palette = null) => {
    if (prefersReducedMotion()) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const startX = targetX + (Math.random() - 0.5) * Math.min(120, w * 0.14);
    const startY = h * 0.96;
    const distY = Math.max(120, startY - targetY);
    const flightFrames = 34 + Math.random() * 14;
    const gravity = 0.085;
    const vx = (targetX - startX) / flightFrames;
    const vy = -(distY / flightFrames + 0.5 * gravity * flightFrames);
    rockets.push({
      x: startX,
      y: startY,
      vx,
      vy,
      gravity,
      targetY,
      palette: palette || pickPalette(seq++),
      trail: [],
    });
  };

  const launchGrandSalute = () => {
    if (prefersReducedMotion()) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const waves = [
      [
        { x: w * 0.22, y: h * 0.20, t: 0 },
        { x: w * 0.78, y: h * 0.18, t: 200 },
      ],
      [
        { x: w * 0.50, y: h * 0.13, t: 580 },
        { x: w * 0.28, y: h * 0.30, t: 880 },
        { x: w * 0.72, y: h * 0.28, t: 1040 },
      ],
      [
        { x: w * 0.16, y: h * 0.34, t: 1560 },
        { x: w * 0.84, y: h * 0.32, t: 1720 },
        { x: w * 0.50, y: h * 0.19, t: 1980 },
      ],
    ];
    waves.forEach((wave) =>
      wave.forEach((item) => {
        schedule(() => {
          if (active) launchRocket(item.x, item.y);
        }, item.t);
      })
    );
  };

  const drawFrame = () => {
    if (!ctx || !canvasEl) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const now = performance.now() * 0.001;

    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);

    // 柔和闪烁的星空
    for (const s of stars) {
      const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(now * 2.2 + s.phase));
      ctx.globalAlpha = a;
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 发光叠加模式：烟花光晕更通透立体
    ctx.globalCompositeOperation = 'lighter';

    // 天空绽放光晕
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      f.r += (f.maxR - f.r) * 0.14;
      f.alpha *= 0.90;
      if (f.alpha < 0.02) {
        flashes.splice(i, 1);
        continue;
      }
      const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      grad.addColorStop(0, f.color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = f.alpha;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 升空轨迹
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.trail.push({ x: r.x, y: r.y });
      if (r.trail.length > 10) r.trail.shift();

      r.x += r.vx;
      r.y += r.vy;
      r.vy += r.gravity;

      for (let t = 0; t < r.trail.length - 1; t++) {
        const a = ((t + 1) / r.trail.length) * 0.72;
        ctx.globalAlpha = a;
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.6 + (t / r.trail.length) * 1.4;
        ctx.beginPath();
        ctx.moveTo(r.trail[t].x, r.trail[t].y);
        ctx.lineTo(r.trail[t + 1].x, r.trail[t + 1].y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff7ed';
      ctx.beginPath();
      ctx.arc(r.x, r.y, 2.5, 0, Math.PI * 2);
      ctx.fill();

      if (r.vy >= -0.4 || r.y <= r.targetY) {
        spawnBurst(r.x, r.y, r.palette);
        rockets.splice(i, 1);
      }
    }

    // 绽放拖尾粒子
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 5) p.trail.shift();

      p.vx *= p.drag;
      p.vy = p.vy * p.drag + p.gravity;
      p.x += p.vx;
      p.y += p.vy;
      p.alpha -= p.decay;

      if (p.alpha <= 0.01) {
        sparks.splice(i, 1);
        continue;
      }

      const flicker = p.twinkle ? 0.65 + 0.35 * Math.sin(now * 28 + i) : 1;
      const drawAlpha = Math.max(0, p.alpha * flicker);

      if (p.trail.length > 1) {
        ctx.beginPath();
        ctx.moveTo(p.trail[0].x, p.trail[0].y);
        for (let t = 1; t < p.trail.length; t++) {
          ctx.lineTo(p.trail[t].x, p.trail[t].y);
        }
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size * 0.9;
        ctx.globalAlpha = drawAlpha * 0.55;
        ctx.stroke();
      }

      ctx.globalAlpha = drawAlpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (active || rockets.length > 0 || sparks.length > 0 || flashes.length > 0) {
      rafId = requestAnimationFrame(drawFrame);
    }
  };

  const updateClock = () => {
    const badge = overlayEl?.querySelector('#ny27-status-badge');
    if (!badge) return;
    const diff = MIDNIGHT_2027 - Date.now();
    if (diff > 0) {
      badge.textContent = `距 2027 零点 · ${formatCountdown(diff)}`;
      badge.classList.add('is-countdown');
    } else {
      badge.textContent = '2027 · 元旦快乐';
      badge.classList.remove('is-countdown');
    }
  };

  const replayRouteAnim = () => {
    const dot = overlayEl?.querySelector('.ny27-train-dot');
    const fill = overlayEl?.querySelector('.ny27-line-fill');
    if (!dot || !fill) return;
    dot.style.animation = 'none';
    fill.style.animation = 'none';
    void dot.offsetWidth;
    dot.style.animation = '';
    fill.style.animation = '';
  };

  const closeWish = () => {
    active = false;
    clearAllTimers();
    if (overlayEl) {
      overlayEl.classList.remove('is-visible');
      setTimeout(() => {
        if (overlayEl && !active) {
          overlayEl.hidden = true;
          cancelAnimationFrame(rafId);
          rockets = [];
          sparks = [];
          flashes = [];
          window.removeEventListener('resize', resizeCanvas);
        }
      }, 320);
    }
  };

  const ensureDom = () => {
    if (overlayEl) return;
    overlayEl = document.createElement('div');
    overlayEl.id = 'ny2027-overlay';
    overlayEl.className = 'ny27-overlay';
    overlayEl.setAttribute('role', 'dialog');
    overlayEl.setAttribute('aria-modal', 'false');
    overlayEl.setAttribute('aria-label', '2027 新年祝福');
    overlayEl.hidden = true;

    overlayEl.innerHTML = `
      <canvas class="ny27-canvas" aria-hidden="true"></canvas>

      <!-- 极简陆家嘴天际线 + 高架疾驰地铁流光 -->
      <div class="ny27-horizon" aria-hidden="true">
        <div class="ny27-viaduct">
          <span class="ny27-express-train"></span>
        </div>
        <svg class="ny27-skyline" viewBox="0 0 1440 160" preserveAspectRatio="xMidYMax slice">
          <path fill="currentColor" d="M0,160 L0,126 L38,126 L38,104 L62,104 L62,120 L92,120 L92,86 L124,86 L124,116 L160,116 L160,96 L190,96 L190,124 L235,124 L235,110 L276,110 L276,130 L328,130 L328,102 L364,102 L364,126 L418,126 L418,88 L434,88 L434,72 L456,72 L456,126 L510,126 L510,108 L548,108 L548,124 L600,124 L600,66 L618,66 L622,42 L628,66 L644,66 L644,124 L688,124 L688,92 L706,92 L706,54 L710,34 L714,54 L714,92 L728,92 L728,118 L758,118 L758,64 C758,42 782,18 796,10 C802,38 806,72 806,118 L836,118 L836,48 L874,48 L874,118 L908,118 L908,82 L944,82 L944,120 L996,120 L996,98 L1038,98 L1038,128 L1094,128 L1094,94 L1128,94 L1128,122 L1182,122 L1182,106 L1220,106 L1220,128 L1278,128 L1278,90 L1312,90 L1312,118 L1360,118 L1360,102 L1402,102 L1402,126 L1440,126 L1440,160 Z"/>
          <!-- 东方明珠球体剪影点缀 -->
          <circle cx="623" cy="86" r="11" fill="currentColor"/>
          <circle cx="623" cy="58" r="7" fill="currentColor"/>
          <!-- 环球金融中心顶部镂空高光 -->
          <rect x="844" y="56" width="22" height="10" rx="2" fill="#060b1d"/>
        </svg>
      </div>

      <div class="ny27-card">
        <button type="button" class="ny27-close" aria-label="关闭祝福">✕</button>
        <div class="ny27-status" id="ny27-status-badge">2027 · 元旦快乐</div>

        <div class="ny27-year-hero" aria-label="2027">2027</div>

        <div class="ny27-route" aria-hidden="true">
          <span class="ny27-station is-from">2026</span>
          <span class="ny27-track">
            <span class="ny27-line-fill"></span>
            <span class="ny27-train-dot"></span>
          </span>
          <span class="ny27-station is-to">2027</span>
        </div>

        <h2 class="ny27-title">下一站，顺遂通勤</h2>
        <p class="ny27-desc">
          愿你这一年：早八总有座、换乘刚到站，<br />
          加班不补班，趟趟都省钱。
        </p>

        <div class="ny27-hint">✨ 点击夜空任意处，放一朵属于你的烟花</div>

        <div class="ny27-actions">
          <button type="button" class="ny27-btn-replay">再放一轮</button>
          <button type="button" class="ny27-btn-ok">进入助手</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlayEl);
    canvasEl = overlayEl.querySelector('.ny27-canvas');
    ctx = canvasEl.getContext('2d');

    overlayEl.querySelector('.ny27-close')?.addEventListener('click', closeWish);
    overlayEl.querySelector('.ny27-btn-ok')?.addEventListener('click', closeWish);
    overlayEl.querySelector('.ny27-btn-replay')?.addEventListener('click', () => {
      launchGrandSalute();
      replayRouteAnim();
    });

    // 点击夜空任意位置直接放烟花
    overlayEl.addEventListener('click', (e) => {
      if (e.target.closest('.ny27-card')) return;
      if (!prefersReducedMotion()) {
        spawnBurst(e.clientX, e.clientY, pickPalette(seq++));
      }
    });
  };

  const playWish = () => {
    ensureDom();
    active = true;
    rockets = [];
    sparks = [];
    flashes = [];
    clearAllTimers();
    overlayEl.hidden = false;
    resizeCanvas();
    updateClock();
    clockTimer = setInterval(updateClock, 1000);
    window.addEventListener('resize', resizeCanvas);
    requestAnimationFrame(() => {
      overlayEl.classList.add('is-visible');
      replayRouteAnim();
    });
    launchGrandSalute();
    // 之后每 2.4 秒轻轻补发 1 朵远景烟花，保持夜空生命力
    if (!prefersReducedMotion()) {
      autoLoopTimer = setInterval(() => {
        if (!active) return;
        const w = window.innerWidth;
        const h = window.innerHeight;
        launchRocket(w * (0.12 + Math.random() * 0.76), h * (0.12 + Math.random() * 0.26));
      }, 2200);
    }
    drawFrame();
    try {
      localStorage.setItem(NY_SEEN_KEY, '1');
    } catch (_) {
      // ignore
    }
  };

  pillBtn?.addEventListener('click', playWish);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && active) closeWish();
  });

  // 正常访问：元旦窗口期内仅首次打开自动弹 1 次；?ny=2027 强制每次预览
  let seen = false;
  try {
    seen = localStorage.getItem(NY_SEEN_KEY) === '1';
  } catch (_) {
    seen = false;
  }
  if (forced || (inWin && !seen)) {
    setTimeout(playWish, 380);
  }
}
