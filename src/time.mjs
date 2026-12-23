// Reading a due time out of one line of text.
//
// Only the HEAD of the line is read for a clock: the part before the first
// " — " or " - " separator. Everything after it is the body, and a weekday or
// "tomorrow" that appears in the body never moves the due time. So:
//
//   "tomorrow at 18:00 — ask how the interview went"   -> due tomorrow 18:00
//   "ask how the interview went"                        -> no due time (held)
//
// An explicit `due` given in code always wins over anything in the text.
// All clock times are local time unless an ISO value carries its own offset.

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const WEEKDAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const PART_OF_DAY = [
  [/\bmorning\b/i, 9],
  [/\b(?:daytime|midday|noon)\b/i, 12],
  [/\bafternoon\b/i, 15],
  [/\bevening\b/i, 19],
  [/\bnight\b/i, 21],
];
const HOUR = 3600e3;
const DAY = 24 * HOUR;

export const KIND_PREFIX = /^\s*(promise|worry|want|follow-up|followup)\s*:\s*/i;

export function splitHead(text) {
  const s = String(text).replace(KIND_PREFIX, '');
  const m = s.match(/\s[-–—]\s/);
  return m ? { head: s.slice(0, m.index), body: s.slice(m.index + m[0].length) } : { head: s, body: '' };
}

function applyClock(d, text, fallbackHour = 9) {
  const t = text.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\b/i) || text.match(/\b(\d{1,2}):(\d{2})\b/);
  if (t) { d.setHours(+t[1], +(t[2] || 0), 0, 0); return d; }
  const pod = PART_OF_DAY.find(([re]) => re.test(text));
  d.setHours(pod ? pod[1] : fallbackHour, 0, 0, 0);
  return d;
}

// "within 3 days" / "within 2 weeks" -> milliseconds, or null.
export function parseWithin(text) {
  const m = String(text).match(/\bwithin\s+(\d+)\s*(d|days?|w|weeks?)\b/i);
  if (!m) return null;
  return /^w/i.test(m[2]) ? +m[1] * 7 * DAY : +m[1] * DAY;
}

// Reads a clock from the head of a line. Returns a Date or null.
export function parseTime(text, now = new Date()) {
  const { head } = splitHead(text);

  // 2026-05-04 or 2026-05-04 09:30 / 2026-05-04T09:30
  let m = head.match(/\b(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?\b/);
  if (m) {
    if (m[4]) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    return applyClock(new Date(+m[1], +m[2] - 1, +m[3]), head);
  }

  // "monday evening", "friday at 10:00": the next such day (today counts if still ahead)
  m = head.match(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*day\b/i);
  if (m) {
    const want = WEEKDAYS[m[1].slice(0, 3).toLowerCase()];
    const d = new Date(now);
    d.setDate(d.getDate() + ((want - d.getDay() + 7) % 7));
    applyClock(d, head);
    if (+d <= +now) d.setDate(d.getDate() + 7);
    return d;
  }

  // "in 2h", "in 30 minutes"
  m = head.match(/\bin\s+(\d+)\s*(h|hours?|m|min|mins|minutes?)\b/i);
  if (m) return new Date(+now + (/^h/i.test(m[2]) ? +m[1] * HOUR : +m[1] * 60e3));

  // "in 3 days", "in a week", optionally "at 10:00"
  m = head.match(/\bin\s+a\s+week\b/i);
  const days = m ? null : head.match(/\bin\s+(\d+)\s*(?:d|days?)\b/i);
  if (m || days) {
    const d = new Date(now);
    d.setDate(d.getDate() + (m ? 7 : +days[1]));
    const t = head.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\b/i);
    if (t) d.setHours(+t[1], +(t[2] || 0), 0, 0);
    return d;
  }

  // "may 4", "4 may", optionally "at 10:00" (default 09:00; past dates roll to next year)
  m = head.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})\b/i)
    || head.match(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i);
  if (m) {
    const monthWord = Number.isNaN(+m[1]) ? m[1] : m[2];
    const dayNum = Number.isNaN(+m[1]) ? +m[2] : +m[1];
    const d = new Date(now.getFullYear(), MONTHS[monthWord.slice(0, 3).toLowerCase()], dayNum, 9, 0);
    const t = head.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\b/i);
    if (t) d.setHours(+t[1], +(t[2] || 0), 0, 0);
    if (+d < +now) d.setFullYear(d.getFullYear() + 1);
    return d;
  }

  // "tomorrow", "tonight", "at 15:00", "tomorrow at 6:30"
  const t = head.match(/\b(?:at\s+)?(\d{1,2}):(\d{2})\b/);
  const tomorrow = /\btomorrow\b/i.test(head);
  const tonight = /\btonight\b/i.test(head);
  if (t || tomorrow || tonight) {
    const d = new Date(now);
    if (tomorrow) d.setDate(d.getDate() + 1);
    applyClock(d, head, tonight ? 21 : 9);
    if (!tomorrow && +d < +now) d.setDate(d.getDate() + 1);
    return d;
  }

  return null;
}

// A strict reader for an explicit due value (the CLI's --when, or a string
// passed as `due` in code). Accepts:
//   2026-05-04T09:00   2026-05-04 09:00   2026-05-04T09:00:00
//   2026-05-04T09:00Z  2026-05-04T09:00+02:00
// A bare date, a rolled-over calendar date or anything else returns null.
export function parseWhen(value) {
  const s = String(value ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (m) {
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0), 0);
    const sane = d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3]
      && d.getHours() === +m[4] && d.getMinutes() === +m[5] && d.getSeconds() === +(m[6] || 0);
    return sane ? d : null;
  }
  m = s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/);
  if (m) {
    // JS can normalise an impossible date (e.g. February 31) into March.
    const day = new Date(m[1] + 'T00:00:00Z');
    if (+m[2] >= 24 || Number.isNaN(+day) || day.toISOString().slice(0, 10) !== m[1]) return null;
    const d = new Date(s);
    return Number.isNaN(+d) ? null : d;
  }
  return null;
}

// Turns text plus an optional explicit due into { dueAt, horizonAt } (Dates or null).
// "within N days" with no other clock gives a soft window: due at the halfway
// point (never sooner than six hours), horizon at N days.
export function deriveTiming(text, { due = null, now = new Date() } = {}) {
  const { head } = splitHead(text);
  const withinMs = parseWithin(head);
  const horizonAt = withinMs == null ? null : new Date(+now + withinMs);
  if (due != null) return { dueAt: due, horizonAt };
  const cleaned = head.replace(/\bwithin\s+\d+\s*(?:d|days?|w|weeks?)\b/i, '').replace(/\s{2,}/g, ' ');
  const at = parseTime(cleaned, now);
  if (at) return { dueAt: at, horizonAt };
  if (withinMs != null) return { dueAt: new Date(+now + Math.max(6 * HOUR, withinMs / 2)), horizonAt };
  return { dueAt: null, horizonAt: null };
}
