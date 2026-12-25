import type { CalendarEvent } from '../shared/types';
import { bestMeetingURL } from './meeting';

/**
 * Port of ICalParser (ICalendarFeedProvider.swift): line unfolding, TZID/UTC/floating/all-day dates, escapes,
 * RECURRENCE-ID overrides, EXDATE and the common RRULE shapes (DAILY / WEEKLY+BYDAY / MONTHLY / YEARLY,
 * INTERVAL, COUNT, UNTIL). Not supported, same as the Mac build: BYMONTHDAY, BYSETPOS, RDATE.
 */

/** webcal(s):// is https with a hint for the OS; anything that is not http(s) is rejected. */
export function normalizeFeedURL(raw: string): string | null {
  let s = raw.trim();
  const lower = s.toLowerCase();
  if (lower.startsWith('webcals://')) s = 'https://' + s.slice(10);
  else if (lower.startsWith('webcal://')) s = 'https://' + s.slice(9);
  try {
    const u = new URL(s);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) return null;
    return u.toString();
  } catch {
    return null;
  }
}

// Outlook / Exchange feeds name zones the Windows way. The common ones, mapped to IANA.
const WINDOWS_ZONES: Record<string, string> = {
  'UTC': 'UTC',
  'GMT Standard Time': 'Europe/London',
  'Greenwich Standard Time': 'Atlantic/Reykjavik',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw',
  'Romance Standard Time': 'Europe/Paris',
  'E. Europe Standard Time': 'Europe/Chisinau',
  'FLE Standard Time': 'Europe/Kiev',
  'GTB Standard Time': 'Europe/Bucharest',
  'Turkey Standard Time': 'Europe/Istanbul',
  'Russian Standard Time': 'Europe/Moscow',
  'Egypt Standard Time': 'Africa/Cairo',
  'South Africa Standard Time': 'Africa/Johannesburg',
  'Arabian Standard Time': 'Asia/Dubai',
  'Arab Standard Time': 'Asia/Riyadh',
  'Israel Standard Time': 'Asia/Jerusalem',
  'Iran Standard Time': 'Asia/Tehran',
  'Pakistan Standard Time': 'Asia/Karachi',
  'India Standard Time': 'Asia/Kolkata',
  'Bangladesh Standard Time': 'Asia/Dhaka',
  'SE Asia Standard Time': 'Asia/Bangkok',
  'China Standard Time': 'Asia/Shanghai',
  'Singapore Standard Time': 'Asia/Singapore',
  'Taipei Standard Time': 'Asia/Taipei',
  'Tokyo Standard Time': 'Asia/Tokyo',
  'Korea Standard Time': 'Asia/Seoul',
  'AUS Eastern Standard Time': 'Australia/Sydney',
  'E. Australia Standard Time': 'Australia/Brisbane',
  'Cen. Australia Standard Time': 'Australia/Adelaide',
  'W. Australia Standard Time': 'Australia/Perth',
  'New Zealand Standard Time': 'Pacific/Auckland',
  'Eastern Standard Time': 'America/New_York',
  'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver',
  'US Mountain Standard Time': 'America/Phoenix',
  'Pacific Standard Time': 'America/Los_Angeles',
  'Alaskan Standard Time': 'America/Anchorage',
  'Hawaiian Standard Time': 'Pacific/Honolulu',
  'Atlantic Standard Time': 'America/Halifax',
  'Canada Central Standard Time': 'America/Regina',
  'Mexico Standard Time': 'America/Mexico_City',
  'Central Standard Time (Mexico)': 'America/Mexico_City',
  'SA Pacific Standard Time': 'America/Bogota',
  'E. South America Standard Time': 'America/Sao_Paulo',
  'Argentina Standard Time': 'America/Buenos_Aires',
};

/** Returns an IANA zone Intl understands, or null for "use the local zone". */
export function resolveZone(tzid: string | undefined): string | null {
  if (!tzid) return null;
  const cleaned = tzid.replace(/^\/+/, '').replace(/^"|"$/g, '');
  const candidates = [cleaned, WINDOWS_ZONES[cleaned]];
  // Some generators prefix a path, e.g. "/mozilla.org/20050126_1/Europe/London".
  const m = cleaned.match(/([A-Za-z_]+\/[A-Za-z_+-]+(?:\/[A-Za-z_+-]+)?)$/);
  if (m) candidates.push(m[1]);
  for (const c of candidates) {
    if (!c) continue;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: c });
      return c;
    } catch { /* not a zone */ }
  }
  return null;
}

interface Wall { y: number; mo: number; d: number; h: number; mi: number; s: number }

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function zoneParts(ts: number, zone: string): Wall {
  let f = fmtCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    fmtCache.set(zone, f);
  }
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(ts))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return { y: p.year, mo: p.month, d: p.day, h: p.hour % 24, mi: p.minute, s: p.second };
}

/** Wall-clock time in `zone` (null = local) to epoch ms. Handles DST by iterating on the zone offset. */
export function wallToEpoch(w: Wall, zone: string | null): number {
  if (zone === null) return new Date(w.y, w.mo - 1, w.d, w.h, w.mi, w.s).getTime();
  if (zone === 'UTC') return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  const target = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = zoneParts(guess, zone);
    const asUTC = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
    const diff = asUTC - target;
    if (diff === 0) break;
    guess -= diff;
  }
  return guess;
}

function epochToWall(ts: number, zone: string | null): Wall {
  if (zone === null) {
    const d = new Date(ts);
    return { y: d.getFullYear(), mo: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), mi: d.getMinutes(), s: d.getSeconds() };
  }
  if (zone === 'UTC') {
    const d = new Date(ts);
    return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() };
  }
  return zoneParts(ts, zone);
}

/** Calendar arithmetic on wall-clock fields; day overflow normalised through Date.UTC. */
function addWall(w: Wall, unit: 'day' | 'week' | 'month' | 'year', n: number): Wall | null {
  let { y, mo, d } = w;
  if (unit === 'day') d += n;
  else if (unit === 'week') d += 7 * n;
  else if (unit === 'month') mo += n;
  else y += n;
  if (unit === 'month' || unit === 'year') {
    // Like Foundation's Calendar, a 31st that doesn't exist in the target month is skipped.
    const probe = new Date(Date.UTC(y, mo - 1, 1));
    const daysIn = new Date(Date.UTC(probe.getUTCFullYear(), probe.getUTCMonth() + 1, 0)).getUTCDate();
    if (d > daysIn) return null;
  }
  const n2 = new Date(Date.UTC(y, mo - 1, d));
  return { ...w, y: n2.getUTCFullYear(), mo: n2.getUTCMonth() + 1, d: n2.getUTCDate() };
}

function weekday(w: Wall): number {
  return new Date(Date.UTC(w.y, w.mo - 1, w.d)).getUTCDay(); // 0 = Sunday
}

interface Prop { params: Record<string, string>; value: string }
interface Parsed { start: number; allDay: boolean; utc: boolean; zone: string | null }

function parseDate(p: Prop): Parsed | null {
  const v = p.value.trim();
  if (v.length === 8 || p.params['VALUE'] === 'DATE') {
    const m = v.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    return { start: new Date(+m[1], +m[2] - 1, +m[3]).getTime(), allDay: true, utc: false, zone: null };
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)/);
  if (!m) return null;
  const utc = m[7] === 'Z';
  const zone = utc ? 'UTC' : resolveZone(p.params['TZID']);
  const w = { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5], s: +m[6] };
  return { start: wallToEpoch(w, zone), allDay: false, utc, zone };
}

export function unescapeText(s: string): string {
  return s.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

/** Where feeds keep the call link when the event's text doesn't have it. */
const CALL_FIELDS = ['X-GOOGLE-CONFERENCE', 'X-MICROSOFT-SKYPETEAMSMEETINGURL', 'X-MICROSOFT-ONLINEMEETINGEXTERNALLINK', 'CONFERENCE'];

const DAY_CODES: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function expand(rule: string, first: Parsed, rangeEnd: number): number[] {
  const kv: Record<string, string> = {};
  for (const part of rule.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) kv[part.slice(0, i).toUpperCase()] = part.slice(i + 1);
  }
  const freq = kv['FREQ'];
  const units: Record<string, 'day' | 'week' | 'month' | 'year'> = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' };
  const unit = freq ? units[freq] : undefined;
  if (!unit) return [first.start];
  const interval = Math.max(1, parseInt(kv['INTERVAL'] ?? '', 10) || 1);
  const count = kv['COUNT'] ? parseInt(kv['COUNT'], 10) : null;
  let limit = rangeEnd;
  if (kv['UNTIL']) {
    const u = parseDate({ params: {}, value: kv['UNTIL'] });
    if (u) limit = Math.min(limit, u.start + 86400_000);
  }
  const zone = first.allDay ? null : first.zone;
  const firstWall = epochToWall(first.start, zone);
  const byDay = (kv['BYDAY'] ?? '').split(',').map((c) => DAY_CODES[c.slice(-2)]).filter((n) => n !== undefined);

  const result: number[] = [];
  let emitted = 0;
  for (let n = 0; n < 2000; n++) {
    const base = addWall(firstWall, unit, n * interval);
    if (!base) continue;
    let candidates: Wall[] = [base];
    if (unit === 'week' && byDay.length) {
      const wd = weekday(base);
      candidates = byDay.map((code) => addWall(base, 'day', code - wd)!).sort((a, b) => wallToEpoch(a, zone) - wallToEpoch(b, zone));
    }
    const baseTs = wallToEpoch(base, zone);
    for (const c of candidates) {
      const ts = wallToEpoch(c, zone);
      if (ts < first.start) continue;
      if (count !== null && emitted >= count) return result;
      if (ts > limit) return result;
      result.push(ts);
      emitted++;
    }
    if (baseTs > limit) break;
  }
  return result;
}

export function parseICS(text: string, rangeStart: number, rangeEnd: number, calendarID = 'ics-feed', source = 'ics'): CalendarEvent[] {
  const unfolded = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
  const events: Record<string, Prop[]>[] = [];
  let current: Record<string, Prop[]> | null = null;
  for (const line of unfolded.split('\n')) {
    if (!line) continue;
    if (line === 'BEGIN:VEVENT') { current = {}; continue; }
    if (line === 'END:VEVENT') { if (current) events.push(current); current = null; continue; }
    if (!current) continue;
    const colon = findValueColon(line);
    if (colon < 0) continue;
    const head = line.slice(0, colon).split(';');
    const name = head[0].toUpperCase();
    const params: Record<string, string> = {};
    for (const p of head.slice(1)) {
      const i = p.indexOf('=');
      if (i > 0) params[p.slice(0, i).toUpperCase()] = p.slice(i + 1).replace(/^"|"$/g, '');
    }
    (current[name] ??= []).push({ params, value: line.slice(colon + 1) });
  }

  // Instances replaced by a RECURRENCE-ID override must not also be generated.
  const overridden = new Set<string>();
  for (const e of events) {
    const uid = e['UID']?.[0]?.value;
    const rid = e['RECURRENCE-ID']?.[0];
    const d = rid && parseDate(rid);
    if (uid && d) overridden.add(`${uid}|${Math.floor(d.start / 1000)}`);
  }

  const out: CalendarEvent[] = [];
  for (const e of events) {
    if (e['STATUS']?.[0]?.value.toUpperCase() === 'CANCELLED') continue;
    const startProp = e['DTSTART']?.[0];
    const start = startProp && parseDate(startProp);
    if (!start) continue;
    const uid = e['UID']?.[0]?.value ?? globalThis.crypto.randomUUID();
    let duration = start.allDay ? 86400_000 : 3600_000;
    const endProp = e['DTEND']?.[0];
    const end = endProp && parseDate(endProp);
    if (end) duration = Math.max(0, end.start - start.start);
    else if (e['DURATION']?.[0]) duration = parseDuration(e['DURATION'][0].value) ?? duration;
    const title = unescapeText(e['SUMMARY']?.[0]?.value ?? 'Untitled');
    const location = e['LOCATION']?.[0] ? unescapeText(e['LOCATION'][0].value) : null;
    const desc = e['DESCRIPTION']?.[0] ? unescapeText(e['DESCRIPTION'][0].value) : '';
    const meeting = bestMeetingURL([...CALL_FIELDS.map((f) => e[f]?.[0]?.value ?? ''), e['URL']?.[0]?.value ?? '', location ?? '', desc].join(' '));

    let starts = [start.start];
    const rule = e['RRULE']?.[0]?.value;
    if (rule) {
      const ex = new Set<number>();
      for (const p of e['EXDATE'] ?? []) {
        for (const v of p.value.split(',')) {
          const d = parseDate({ params: v.includes('T') ? p.params : { VALUE: 'DATE' }, value: v });
          if (d) ex.add(Math.floor(d.start / 1000));
        }
      }
      starts = expand(rule, start, rangeEnd).filter((s) => !ex.has(Math.floor(s / 1000)));
    }
    for (const s of starts) {
      const endAt = s + duration;
      if (endAt < rangeStart || s > rangeEnd) continue;
      if (!e['RECURRENCE-ID'] && overridden.has(`${uid}|${Math.floor(s / 1000)}`)) continue;
      out.push({
        dedupeKey: `ics:${uid}:${Math.floor(s / 1000)}`,
        eventID: uid, calendarID, source, title, startAt: s, endAt, isAllDay: start.allDay,
        meetingURL: meeting, location,
      });
    }
  }
  return out;
}

/** The first colon that is not inside a quoted parameter value. */
function findValueColon(line: string): number {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (c === ':' && !quoted) return i;
  }
  return -1;
}

function parseDuration(v: string): number | null {
  const m = v.match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  const [, sign, w, d, h, mi, s] = m;
  const ms = (((+(w ?? 0) * 7 + +(d ?? 0)) * 24 + +(h ?? 0)) * 60 + +(mi ?? 0)) * 60_000 + +(s ?? 0) * 1000;
  return sign === '-' ? -ms : ms;
}
