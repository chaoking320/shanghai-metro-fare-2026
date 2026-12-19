/**
 * 顶部起点⇄终点双搜索栏
 */
import { createDropdownNav } from '../core/dropdownNav.js';

export function createSearchBar(mountEl, { data, onSelectOrigin, onSelectDest, onSwap, onReset, onQuickFare, shouldFocusDest = () => true }) {
  const stationByName = new Map(data.stations.map((s) => [s.n, s]));

  mountEl.innerHTML = `
    <div class="search-row">
      <div class="st-input-wrap" data-role="origin">
        <span class="st-input-label origin">起点</span>
        <input type="text" class="st-input" id="input-origin" placeholder="输入站名 / 拼音 / 首字母 (如 rmgc)" autocomplete="off" />
        <button type="button" class="st-clear" id="clear-origin" title="清除起点" tabindex="-1" hidden>✕</button>
        <div class="st-dropdown" id="drop-origin" hidden></div>
      </div>

      <button type="button" class="swap-btn" id="btn-swap" title="互换起终点" tabindex="-1">⇄ 互换</button>

      <div class="st-input-wrap" data-role="dest">
        <span class="st-input-label dest">终点</span>
        <input type="text" class="st-input" id="input-dest" placeholder="输入到达站 (或直接点地图任意站)" autocomplete="off" />
        <button type="button" class="st-clear" id="clear-dest" title="清除终点" tabindex="-1" hidden>✕</button>
        <div class="st-dropdown" id="drop-dest" hidden></div>
      </div>

      <button type="button" class="reset-btn" id="btn-reset">清空</button>
    </div>
  `;

  const searchRow = mountEl.querySelector('.search-row');
  const originLabel = mountEl.querySelector('.st-input-label.origin');
  const destWrap = mountEl.querySelector('[data-role="dest"]');
  const swapBtn = mountEl.querySelector('#btn-swap');
  const inO = mountEl.querySelector('#input-origin');
  const inD = mountEl.querySelector('#input-dest');
  const clrO = mountEl.querySelector('#clear-origin');
  const clrD = mountEl.querySelector('#clear-dest');
  const dropO = mountEl.querySelector('#drop-origin');
  const dropD = mountEl.querySelector('#drop-dest');

  function searchStations(q) {
    const key = q.trim().toLowerCase();
    if (!key) {
      // 默认推荐常用大站（马陆、淞虹路置于末尾）
      const hot = ['人民广场', '虹桥火车站', '陆家嘴', '徐家汇', '世纪大道', '静安寺', '上海火车站', '迪士尼', '马陆', '淞虹路'];
      return hot.map((n) => stationByName.get(n)).filter(Boolean);
    }
    const exact = [];
    const prefix = [];
    const fuzzy = [];
    for (const s of data.stations) {
      const nl = s.n.toLowerCase();
      if (nl === key) exact.push(s);
      else if (nl.startsWith(key) || s.ini.startsWith(key) || s.py.startsWith(key)) prefix.push(s);
      else if (nl.includes(key) || s.ini.includes(key) || s.py.includes(key)) fuzzy.push(s);
    }
    return [...exact, ...prefix, ...fuzzy].slice(0, 14);
  }

  function renderDropdown(dropEl, list, onPick) {
    if (list.length === 0) {
      dropEl.innerHTML = `<div class="st-option"><span style="color:#64748b">未找到匹配站点</span></div>`;
      dropEl.hidden = false;
      return;
    }
    dropEl.innerHTML = list
      .map((s) => {
        const pills = [];
        const seen = new Set();
        for (const lid of s.lines) {
          const L = data.lines[lid];
          if (seen.has(L.name)) continue;
          seen.add(L.name);
          const shortL = L.name.replace('号线', '').replace('轨道交通', '');
          pills.push(`<span class="line-pill" style="background:${L.color}">${shortL}</span>`);
        }
        return `
          <div class="st-option" data-sid="${s.id}">
            <span class="st-option-name">
              ${s.n}
              ${s.vt ? '<span class="vt-mini">虚拟换乘</span>' : ''}
              ${!s.reg ? '<span class="vt-mini" style="color:#0369a1;background:#f0f9ff;border-color:#bae6fd">市域线</span>' : ''}
            </span>
            <span class="line-pills">${pills.join('')}</span>
          </div>
        `;
      })
      .join('');
    dropEl.hidden = false;
    dropEl.querySelectorAll('.st-option[data-sid]').forEach((row) => {
      row.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const sid = Number(row.dataset.sid);
        dropEl.hidden = true;
        onPick(sid);
      });
    });
  }

  function bindInput(inputEl, dropEl, clrEl, onPick, onClear) {
    createDropdownNav(inputEl, dropEl, {
      getList: () => searchStations(inputEl.value),
      onRender: renderDropdown,
      onPick,
    });
    inputEl.addEventListener('input', () => {
      clrEl.hidden = !inputEl.value;
    });
    clrEl.addEventListener('click', () => {
      inputEl.value = '';
      clrEl.hidden = true;
      onClear();
    });
  }

  bindInput(inO, dropO, clrO, (sid) => {
    onSelectOrigin(sid);
    if (sid !== null && !inD.value.trim() && shouldFocusDest()) {
      setTimeout(() => inD.focus(), 20);
    }
  }, () => onSelectOrigin(null));
  bindInput(inD, dropD, clrD, onSelectDest, () => onSelectDest(null));

  mountEl.querySelector('#btn-swap').addEventListener('click', onSwap);
  mountEl.querySelector('#btn-reset').addEventListener('click', onReset);

  mountEl.querySelectorAll('.quick-fare-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fare = Number(btn.dataset.qfare);
      mountEl.querySelectorAll('.quick-fare-chip').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (onQuickFare) onQuickFare(fare);
    });
  });

  return {
    setCircleMode(isCircleOnly) {
      if (inD) {
        inD.placeholder = isCircleOnly
          ? '选填：输终点查单程（不填看通勤圈）'
          : '输入到达站 (或直接点地图任意站)';
      }
    },
    sync(originId, destId, activeQuickFare = null) {
      const o = originId != null ? data.stations[originId] : null;
      const d = destId != null ? data.stations[destId] : null;
      inO.value = o ? o.n : '';
      clrO.hidden = !o;
      inD.value = d ? d.n : '';
      clrD.hidden = !d;
      mountEl.querySelectorAll('.quick-fare-chip').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.qfare) === activeQuickFare);
      });
    },
  };
}
