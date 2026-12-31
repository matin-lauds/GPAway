'use strict';

const { canonicalTerm, sanitizeSection, withDates } = require('../../assets/term-planner-store');

/**
 * 转义 iCalendar 文本字段中的特殊字符。
 * @param {string} text 原始文本
 * @returns {string}
 */
function escapeIcalText(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
}

// RFC 5545 给出的行长按 UTF-8 字节计，折行不得拆开中文或代理对。
function foldIcalLine(line) {
  let width = 0;
  let result = '';
  for (const char of line) {
    const cp = char.codePointAt(0);
    const size = cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
    if (width + size > 75) {
      result += '\r\n ';
      width = 1;
    }
    width += size;
    result += char;
  }
  return result;
}

// 客户端离线导入时也要能解释时区，尤其是美国校区跨夏令时的重复课程。
function calendarZone(zone) {
  const transitions = zone === 'Asia/Shanghai'
    ? ['BEGIN:STANDARD', 'DTSTART:19920101T000000', 'TZOFFSETFROM:+0800', 'TZOFFSETTO:+0800', 'END:STANDARD']
    : ['BEGIN:DAYLIGHT', 'DTSTART:20070311T020000', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400',
      'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT',
      'BEGIN:STANDARD', 'DTSTART:20071104T020000', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500',
      'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD'];
  return ['BEGIN:VTIMEZONE', 'TZID:' + zone, ...transitions, 'END:VTIMEZONE'];
}

const icalDate = ms => new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '');

function endOfLocalDay(date, zone) {
  const end = Date.parse(date) + 86400000 - 1000;
  // Both supported zones have whole-hour offsets and no transition at midnight.
  const hour = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', hour: '2-digit'
  }).format(end));
  const offset = hour < 12 ? hour + 1 : hour - 23;
  return icalDate(end - offset * 3600000) + 'Z';
}

function appendMeetings(lines, skipped, bucket, plan, subscription) {
  const days = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const term = canonicalTerm(bucket?.termCode);
  const zone = term.endsWith('W') ? 'Asia/Shanghai' : 'America/New_York';
  const updated = Date.parse(subscription?.updatedAt);
  const nowStamp = icalDate(Number.isFinite(updated) ? updated : Date.now()) + 'Z';
  const sequence = Math.max(0, Math.min(2147483647, Number(subscription?.revision) || 0));
  for (const raw of Array.isArray(plan?.sections) ? plan.sections : []) {
    const sec = sanitizeSection(raw);
    if (!sec || canonicalTerm(sec.termCode) !== term) continue;
    if (!sec.meetings.length) skipped.add(sec.courseCode);
    sec.meetings.forEach((meeting, idx) => {
      const mt = withDates(meeting, sec);
      // 缺失起止日期时不能按导出当天虚构 16 次课。
      if (mt.isTbd || !mt.startDate || !mt.endDate) return skipped.add(sec.courseCode);
      let first = Date.parse(mt.startDate);
      while (!mt.days.includes(new Date(first).getUTCDay())) first += 86400000;
      if (first > Date.parse(mt.endDate)) return skipped.add(sec.courseCode);
      const byDay = mt.days.map(d => days[d]).join(',');
      // Match the weekly and paper views, including each part of a hybrid section.
      const location = mt.room || (mt.isOnline ? 'Online' : '');
      const description = [`${sec.courseCode} · ${sec.credits} 学分`, sec.faculty.join(', '), mt.method, bucket.termLabel || term]
        .filter(Boolean).join('\n');
      const identity = sec.sectionNumber ? sec.courseCode.replace(' ', '-') + '-' + sec.sectionNumber : sec.sectionId;
      lines.push(
        'BEGIN:VEVENT',
        `UID:gpaway-${identity}-${idx}-${term}@gpaway.cn`,
        'DTSTAMP:' + nowStamp,
        ...(subscription ? ['LAST-MODIFIED:' + nowStamp, 'SEQUENCE:' + sequence] : []),
        `DTSTART;TZID=${zone}:${icalDate(first + mt.startMin * 60000)}`,
        `DTEND;TZID=${zone}:${icalDate(first + mt.endMin * 60000)}`,
        `RRULE:FREQ=WEEKLY;BYDAY=${byDay};UNTIL=${endOfLocalDay(mt.endDate, zone)}`,
        'SUMMARY:' + escapeIcalText(`${sec.sectionName} ${sec.title}`.trim()),
        ...(location ? ['LOCATION:' + escapeIcalText(location)] : []),
        'DESCRIPTION:' + escapeIcalText(description), 'END:VEVENT'
      );
    });
  }
}

function calendarDocument(items, name, subscription) {
  const zones = [...new Set(items.map(({bucket}) =>
    canonicalTerm(bucket.termCode).endsWith('W') ? 'Asia/Shanghai' : 'America/New_York'))];
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GPAway//Course Calendar//ZH', 'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:' + escapeIcalText(name),
    ...(zones.length === 1 ? ['X-WR-TIMEZONE:' + zones[0]] : []),
    ...(subscription ? ['REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M'] : []),
    ...zones.flatMap(calendarZone)
  ];
  const skipped = new Set();
  for (const {bucket, plan} of items) appendMeetings(lines, skipped, bucket, plan, subscription);
  lines.push('END:VCALENDAR');
  return { ics: lines.map(foldIcalLine).join('\r\n') + '\r\n', skipped: [...skipped] };
}

function buildCalendar(bucket, plan) {
  const name = `GPAway · ${bucket?.termLabel || bucket?.termCode || ''} (${plan?.name || '方案 1'})`;
  return calendarDocument([{bucket, plan}], name);
}

module.exports = { calendarDocument, buildCalendar };
