/**
 * Pure helpers for availability slots. No Angular, no dependencies.
 *
 * A slot key is the slot's start as wall-clock time in the event's IANA timezone,
 * formatted `YYYY-MM-DDTHH:mm` (see docs/availability-design.md). Keys are only turned
 * into real instants when the organizer confirms a time.
 */
import { AvailabilityResponse, AvailabilitySelection, SlotKey, SlotSummary } from '../models/availability';

export interface SlotLayout {
  dates: string[];
  dayStartMinutes: number;
  dayEndMinutes: number;
  slotMinutes: number;
}

export const MINUTES_PER_DAY = 24 * 60;

export function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

export function slotKey(date: string, minutes: number): SlotKey {
  return `${date}T${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

export function parseSlotKey(key: SlotKey): { date: string; minutes: number } {
  const [date, time] = key.split('T');
  const [h, m] = time.split(':').map(Number);
  return { date, minutes: h * 60 + m };
}

/** Candidate days, unique and ascending (`YYYY-MM-DD` sorts lexically). */
export function sortedDates(dates: readonly string[]): string[] {
  return [...new Set(dates)].sort();
}

/** Start minute of every slot in one day. */
export function slotStartMinutes(layout: SlotLayout): number[] {
  const times: number[] = [];
  if (layout.slotMinutes <= 0) return times;
  for (let m = layout.dayStartMinutes; m < layout.dayEndMinutes; m += layout.slotMinutes) {
    times.push(m);
  }
  return times;
}

/** Every slot key of an event, in the canonical order shared with the backend. */
export function generateSlotKeys(layout: SlotLayout): SlotKey[] {
  const times = slotStartMinutes(layout);
  return sortedDates(layout.dates).flatMap((date) => times.map((m) => slotKey(date, m)));
}

// ---------------------------------------------------------------------------
// Timezone conversion (wall-clock in an IANA zone -> instant), via Intl only.
// ---------------------------------------------------------------------------

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = zoneFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    zoneFormatters.set(timeZone, fmt);
  }
  return fmt;
}

/** Offset of `timeZone` from UTC at the given instant, in milliseconds (east positive). */
function zoneOffsetMs(instantMs: number, timeZone: string): number {
  const parts = zoneFormatter(timeZone).formatToParts(new Date(instantMs));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const wallAsUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  );
  return wallAsUtc - Math.floor(instantMs / 1000) * 1000;
}

/**
 * The instant at which the wall clock in `timeZone` reads `date` + `minutes`.
 * `minutes` may be 1440 (midnight at the end of the day). Inside a DST gap the
 * result lands just after the gap, which is what calendar apps do too.
 */
export function zonedTimeToInstant(date: string, minutes: number, timeZone: string): Date {
  const [y, mo, d] = date.split('-').map(Number);
  const wallAsUtc = Date.UTC(y, mo - 1, d, 0, minutes);
  const o1 = zoneOffsetMs(wallAsUtc, timeZone);
  const t1 = wallAsUtc - o1;
  const o2 = zoneOffsetMs(t1, timeZone);
  if (o1 === o2) return new Date(t1);
  const t2 = wallAsUtc - o2;
  if (zoneOffsetMs(t2, timeZone) === o2) return new Date(t2);
  // The wall time does not exist (DST gap): use the instant just after the gap.
  return new Date(Math.max(t1, t2));
}

/** The wall-clock slot key at which an instant falls in `timeZone` (inverse of the above). */
export function instantToSlotKey(iso: string, timeZone: string): SlotKey {
  const parts = zoneFormatter(timeZone).formatToParts(new Date(iso));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const date = `${get('year')}-${pad2(get('month'))}-${pad2(get('day'))}`;
  return slotKey(date, (get('hour') % 24) * 60 + get('minute'));
}

/** ISO instants for a meeting starting at `key` and lasting `durationMinutes`. */
export function slotRangeToIso(
  key: SlotKey,
  durationMinutes: number,
  timeZone: string,
): { startAt: string; endAt: string } {
  const { date, minutes } = parseSlotKey(key);
  return {
    startAt: zonedTimeToInstant(date, minutes, timeZone).toISOString(),
    endAt: zonedTimeToInstant(date, minutes + durationMinutes, timeZone).toISOString(),
  };
}

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** Today's date in the browser's timezone, as `YYYY-MM-DD`. */
export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

// ---------------------------------------------------------------------------
// Labels. Dates and times here are wall-clock values, so they are formatted as
// UTC to stop the browser's own timezone from shifting them.
// ---------------------------------------------------------------------------

const timeLabelFormat = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
});

function dateAsUtc(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** `540` -> `9:00 AM` (locale dependent). */
export function formatMinutes(minutes: number): string {
  return timeLabelFormat.format(new Date(Date.UTC(1970, 0, 1, 0, minutes)));
}

export function formatDate(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(dateAsUtc(date));
}

/** `Thu, Dec 10 · 9:00 AM – 9:30 AM` for a slot (or a longer meeting from that slot). */
export function formatSlotRange(key: SlotKey, durationMinutes: number): string {
  const { date, minutes } = parseSlotKey(key);
  const day = formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' });
  return `${day} · ${formatMinutes(minutes)} – ${formatMinutes(minutes + durationMinutes)}`;
}

/** Long date and time range of a confirmed instant range, shown in `timeZone`. */
export function formatInstantRange(
  startIso: string,
  endIso: string,
  timeZone?: string,
): { date: string; time: string } {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const date = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone,
  }).format(start);
  const time = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).formatRange(start, end);
  return { date, time };
}

// ---------------------------------------------------------------------------
// Selections and group summary.
// ---------------------------------------------------------------------------

export function selectionFromLists(optimal: readonly SlotKey[], couldWork: readonly SlotKey[]): AvailabilitySelection {
  const selection: Record<SlotKey, 'optimal' | 'couldWork'> = {};
  for (const key of couldWork) selection[key] = 'couldWork';
  for (const key of optimal) selection[key] = 'optimal';
  return selection;
}

/** Splits a selection into the API's two lists, in slot order. */
export function selectionToLists(
  selection: AvailabilitySelection,
  slotOrder: readonly SlotKey[],
): { optimal: SlotKey[]; couldWork: SlotKey[] } {
  const optimal: SlotKey[] = [];
  const couldWork: SlotKey[] = [];
  for (const key of slotOrder) {
    const level = selection[key];
    if (level === 'optimal') optimal.push(key);
    else if (level === 'couldWork') couldWork.push(key);
  }
  return { optimal, couldWork };
}

export interface GroupSummary {
  summary: SlotSummary[];
  best: SlotKey[];
  totalResponders: number;
}

/**
 * Per-slot counts and best slots, using the ranking from the design doc:
 * `canAttend` descending, then `optimal.length` descending; every slot tied for
 * first is best, provided at least one person can attend.
 */
export function summarize(slots: readonly SlotKey[], responses: readonly AvailabilityResponse[]): GroupSummary {
  const bySlot = new Map<SlotKey, SlotSummary>(
    slots.map((slot) => [slot, { slot, optimal: [], couldWork: [], canAttend: 0 }]),
  );
  for (const response of responses) {
    for (const key of response.optimal) bySlot.get(key)?.optimal.push(response.user._id);
    for (const key of response.couldWork) bySlot.get(key)?.couldWork.push(response.user._id);
  }
  const summary = [...bySlot.values()];
  let top = { canAttend: 0, optimal: 0 };
  for (const s of summary) {
    s.canAttend = s.optimal.length + s.couldWork.length;
    if (s.canAttend > top.canAttend || (s.canAttend === top.canAttend && s.optimal.length > top.optimal)) {
      top = { canAttend: s.canAttend, optimal: s.optimal.length };
    }
  }
  const best =
    top.canAttend < 1
      ? []
      : summary
          .filter((s) => s.canAttend === top.canAttend && s.optimal.length === top.optimal)
          .map((s) => s.slot);
  // Like the backend, everyone with a response counts, even if they marked nothing.
  return { summary, best, totalResponders: responses.length };
}

// ---------------------------------------------------------------------------
// Grid view models shared by the painter and the heatmap.
// ---------------------------------------------------------------------------

export interface GridDay {
  date: string;
  weekday: string;
  label: string;
}

export interface GridTime {
  minutes: number;
  /** Shown on the hour, and on the first row whatever it is. */
  label: string | null;
  isHour: boolean;
}

export interface GridCell {
  key: SlotKey;
  row: number;
  col: number;
}

export function gridDays(dates: readonly string[]): GridDay[] {
  return sortedDates(dates).map((date) => ({
    date,
    weekday: formatDate(date, { weekday: 'short' }),
    label: formatDate(date, { month: 'short', day: 'numeric' }),
  }));
}

export function gridTimes(layout: SlotLayout): GridTime[] {
  return slotStartMinutes(layout).map((minutes, i) => {
    const isHour = minutes % 60 === 0;
    return { minutes, isHour, label: isHour || i === 0 ? formatMinutes(minutes) : null };
  });
}

/** Cells in row-major order, which is how CSS grid auto-places them. */
export function gridCells(days: readonly GridDay[], times: readonly GridTime[]): GridCell[] {
  return times.flatMap((t, row) => days.map((d, col) => ({ key: slotKey(d.date, t.minutes), row, col })));
}

/** Row height that keeps an hour roughly the same height whatever the slot length. */
export function cellHeightPx(slotMinutes: number): number {
  if (slotMinutes <= 15) return 13;
  if (slotMinutes <= 30) return 20;
  return 30;
}
