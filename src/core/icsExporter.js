/**
 * 手机日历提醒 (.ics) 纯前端生成器（RFC 5545）
 * 支持 iOS / 安卓 / macOS / Windows 系统日历一键导入开卡与到期/用完提醒
 */

function escapeIcsText(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function ymdCompact(dateStr) {
  return String(dateStr || '').replace(/-/g, '');
}

function shiftDateStr(dateStr, deltaDays) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatUtcStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    date.getUTCFullYear() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    'T' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z'
  );
}

/**
 * 生成结构化日历事件清单，供 UI 预览与 .ics 导出共用
 */
export function getPassScheduleEvents({
  buys = [],
  shareUrl = 'https://metro.shanyiai.site/',
  routeLabel = '',
  primaryNew = 0,
} = {}) {
  const validBuys = (buys || [])
    .filter(
      (b) =>
        b &&
        /^\d{4}-\d{2}-\d{2}$/.test(b.dateStr || '') &&
        /^\d{4}-\d{2}-\d{2}$/.test(b.validToStr || '')
    )
    .slice(0, 8);

  const routeNote = routeLabel
    ? `通勤路线：${routeLabel}`
    : primaryNew > 0
      ? `单程新票价：¥${primaryNew}`
      : '';
  const safeUrl = shareUrl || 'https://metro.shanyiai.site/';
  const events = [];

  validBuys.forEach((b, idx) => {
    const startCompact = ymdCompact(b.dateStr);
    const nextDateStr = shiftDateStr(b.dateStr, 1);
    if (!startCompact || !nextDateStr) return;

    const descParts = [
      `上海地铁 ${b.n} 次计次票（¥${b.price}），有效期 ${b.dateStr} 至 ${b.validToStr}（激活当日+30自然日）。`,
    ];
    if (routeNote) descParts.push(routeNote);
    if (idx === 0 && b.preCashCount > 0) {
      descParts.push(
        `节前建议先刷码 ${b.preCashCount} 次${b.preHolidays?.length ? `（避开${b.preHolidays.join('、')}）` : ''}，今日再开卡更省。`
      );
    } else if (idx > 0 && b.gapCashCount > 0) {
      descParts.push(
        `空档先刷码 ${b.gapCashCount} 次${b.gapHolidays?.length ? `（避开${b.gapHolidays.join('、')}）` : ''}后再开此卡。`
      );
    }
    if (b.usedOutStr) {
      descParts.push(`预计用完日：${b.usedOutStr}。`);
    } else if (b.leftover > 0) {
      descParts.push(`预计期满余 ${b.leftover} 次，周末短途记得优先刷次卡。`);
    }
    descParts.push(`方案还原链接：${safeUrl}`);

    events.push({
      uid: `shmetro-open-${idx + 1}-${startCompact}@metro.shanyiai.site`,
      dateStr: b.dateStr,
      nextDateStr,
      kind: 'open',
      summary: `🚇 开上海地铁 ${b.n}次计次票（¥${b.price}）`,
      description: descParts.join('\n'),
      alarmTrigger: '-PT4H',
      alarmText: '前一晚 20:00 提醒',
      alarmDesc: `明早记得在 Metro 大都会开通 ${b.n} 次计次票`,
    });

    const endRef =
      b.usedOutStr && /^\d{4}-\d{2}-\d{2}$/.test(b.usedOutStr) ? b.usedOutStr : b.validToStr;
    const remindDate = shiftDateStr(endRef, -1);
    if (remindDate && remindDate > b.dateStr) {
      const remCompact = ymdCompact(remindDate);
      const remNextStr = shiftDateStr(remindDate, 1);
      const endStatus = b.usedOutStr ? '预计用完' : '到期';
      const endDesc = [
        `手头的 ${b.n} 次计次票明日（${endRef}）${endStatus}，请查看 Metro 大都会余次：`,
        '· 若还有余次，周末/晚间出门优先刷掉避免作废；',
        '· 若刚好用完，可点下方链接复核下期是否遇到长假错峰再续卡。',
        `方案还原链接：${safeUrl}`,
      ].join('\n');

      events.push({
        uid: `shmetro-end-${idx + 1}-${remCompact}@metro.shanyiai.site`,
        dateStr: remindDate,
        nextDateStr: remNextStr,
        kind: 'end',
        summary: `⏰ 地铁 ${b.n}次卡明日${endStatus}`,
        description: endDesc,
        alarmTrigger: 'PT9H',
        alarmText: '当天 09:00 提醒',
        alarmDesc: `地铁 ${b.n}次卡明日${endStatus}，记得检查余次或准备续卡`,
      });
    }
  });

  return events;
}

/**
 * 构建开卡 + 到期/用完前瞻提醒 .ics 内容
 */
export function buildPassScheduleIcs(opts = {}) {
  const events = getPassScheduleEvents(opts);
  const stamp = formatUtcStamp(new Date());

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ShanYi AI//Shanghai Metro 2026//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:上海地铁买卡提醒',
  ];

  for (const ev of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${ev.uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymdCompact(ev.dateStr)}`,
      `DTEND;VALUE=DATE:${ymdCompact(ev.nextDateStr)}`,
      `SUMMARY:${escapeIcsText(ev.summary)}`,
      `DESCRIPTION:${escapeIcsText(ev.description)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(ev.alarmDesc)}`,
      `TRIGGER:${ev.alarmTrigger}`,
      'END:VALARM',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return {
    icsText: lines.join('\r\n') + '\r\n',
    eventCount: events.length,
  };
}

/**
 * 触发浏览器下载 .ics 文件（微信内置浏览器拦截下载时返回提示原因）
 */
export function downloadPassScheduleIcs(opts = {}) {
  const { icsText, eventCount } = buildPassScheduleIcs(opts);
  if (eventCount === 0) {
    return { ok: false, reason: 'empty', eventCount: 0 };
  }
  const isWeChat =
    typeof navigator !== 'undefined' && /MicroMessenger/i.test(navigator.userAgent || '');
  if (isWeChat) {
    return { ok: false, reason: 'wechat', eventCount };
  }
  const blob = new Blob([icsText], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'shanghai-metro-pass-reminders.ics';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { ok: true, reason: 'ok', eventCount };
}
