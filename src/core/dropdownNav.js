/**
 * 站点联想下拉框键盘导航
 * - 支持 ArrowDown / ArrowUp 循环切换高亮并自动滚动到可视区
 * - 支持 Enter 确认当前高亮项、Escape 关闭下拉、mouseenter 同步高亮
 */
export function createDropdownNav(inputEl, dropEl, { getList, onRender, onPick }) {
  let activeIdx = 0;

  const getRows = () => [...dropEl.querySelectorAll('.st-option[data-sid]')];

  const syncHighlight = () => {
    const rows = getRows();
    if (!rows.length) {
      activeIdx = -1;
      return;
    }
    if (activeIdx < 0) activeIdx = rows.length - 1;
    if (activeIdx >= rows.length) activeIdx = 0;
    rows.forEach((row, i) => {
      const isAct = i === activeIdx;
      row.classList.toggle('active', isAct);
      if (isAct) row.scrollIntoView({ block: 'nearest' });
    });
  };

  const openAndRender = () => {
    const list = getList();
    activeIdx = list.length ? 0 : -1;
    onRender(dropEl, list, onPick);
    syncHighlight();
    getRows().forEach((row, i) => {
      row.addEventListener('mouseenter', () => {
        activeIdx = i;
        syncHighlight();
      });
    });
  };

  inputEl.addEventListener('focus', openAndRender);
  inputEl.addEventListener('input', openAndRender);

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (dropEl.hidden) {
        openAndRender();
        return;
      }
      const rows = getRows();
      if (!rows.length) return;
      activeIdx =
        e.key === 'ArrowDown'
          ? (activeIdx + 1) % rows.length
          : (activeIdx - 1 + rows.length) % rows.length;
      syncHighlight();
    } else if (e.key === 'Enter') {
      const rows = getRows();
      if (!dropEl.hidden && rows.length && activeIdx >= 0 && rows[activeIdx]) {
        e.preventDefault();
        const sid = Number(rows[activeIdx].dataset.sid);
        dropEl.hidden = true;
        onPick(sid);
      } else {
        const list = getList();
        if (list.length) {
          e.preventDefault();
          dropEl.hidden = true;
          onPick(list[0].id);
        }
      }
    } else if (e.key === 'Escape') {
      dropEl.hidden = true;
    }
  });

  inputEl.addEventListener('blur', () => {
    setTimeout(() => {
      dropEl.hidden = true;
    }, 150);
  });
}
