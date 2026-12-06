/**
 * Pure availability logic for the when2meet-style scheduling feature.
 *
 * No Express and no Mongoose here: every function takes plain values and
 * returns plain values, so it can be unit tested directly. The rules follow
 * docs/availability-design.md.
 */

export const ALLOWED_SLOT_MINUTES = [15, 30, 60] as const;
export const DEFAULT_SLOT_MINUTES = 30;
export const MAX_DATES = 14;

/** The scheduling fields stored on an Event. */
export interface SchedulingFields {
  dates: string[];
  dayStartMinutes: number;
  dayEndMinutes: number;
  slotMinutes: number;
  timezone: string;
}

/** One user's saved availability. `userId` is a plain string id. */
export interface AvailabilityResponse {
  userId: string;
  optimal: string[];
  couldWork: string[];
}

export interface SlotSummary {
  slot: string;
  optimal: string[];
  couldWork: string[];
  canAttend: number;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; message: string };

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;
const TIMEZONE_RE = /^[A-Za-z0-9_+\-\/]+$/;

const pad2 = (n: number) => String(n).padStart(2, "0");

/** True for a 24-character hex string, the only ObjectId form the API accepts. */
export function isObjectIdString(value: unknown): value is string {
  return typeof value === "string" && OBJECT_ID_RE.test(value);
}

/** True for a real calendar date written as `YYYY-MM-DD`. */
export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/** True for a time zone name the runtime recognises, e.g. `America/Los_Angeles`. */
export function isValidTimezone(value: unknown): value is string {
  if (typeof value !== "string" || !TIMEZONE_RE.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * Generate the event's slot keys, in order:
 * dates ascending, then times from dayStartMinutes up to (excluding) dayEndMinutes.
 *
 * Returns an empty list for events without (valid) scheduling fields, such as
 * events created before the availability feature existed.
 */
export function generateSlots(event: Partial<SchedulingFields> | null | undefined): string[] {
  if (!event) return [];
  const { dates, dayStartMinutes: start, dayEndMinutes: end } = event;
  const step = event.slotMinutes ?? DEFAULT_SLOT_MINUTES;
  if (!Array.isArray(dates) || dates.length === 0) return [];
  if (!Number.isInteger(start) || !Number.isInteger(end) || !Number.isInteger(step)) return [];
  if ((step as number) <= 0 || (start as number) < 0 || (end as number) > 1440) return [];

  const sortedDates = Array.from(new Set(dates.map(String))).sort();
  const slots: string[] = [];
  for (const date of sortedDates) {
    for (let m = start as number; m < (end as number); m += step as number) {
      slots.push(`${date}T${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`);
    }
  }
  return slots;
}

/**
 * Validate the scheduling part of a create-event request body.
 * On success the value has dates sorted ascending and slotMinutes defaulted.
 */
export function validateSchedulingInput(input: unknown): ValidationResult<SchedulingFields> {
  const body = (input ?? {}) as Record<string, unknown>;
  const { dates, dayStartMinutes, dayEndMinutes, timezone } = body;
  const slotMinutes =
    body.slotMinutes === undefined || body.slotMinutes === null
      ? DEFAULT_SLOT_MINUTES
      : body.slotMinutes;

  if (!Array.isArray(dates)) {
    return { ok: false, message: "dates must be an array of YYYY-MM-DD strings" };
  }
  if (dates.length < 1 || dates.length > MAX_DATES) {
    return { ok: false, message: `dates must contain between 1 and ${MAX_DATES} days` };
  }
  for (const d of dates) {
    if (!isValidDateString(d)) {
      return { ok: false, message: `Invalid date: ${String(d)} (expected YYYY-MM-DD)` };
    }
  }
  if (new Set(dates).size !== dates.length) {
    return { ok: false, message: "dates must not contain duplicates" };
  }

  if (!Number.isInteger(dayStartMinutes) || (dayStartMinutes as number) < 0 || (dayStartMinutes as number) > 1439) {
    return { ok: false, message: "dayStartMinutes must be an integer from 0 to 1439" };
  }
  if (
    !Number.isInteger(dayEndMinutes) ||
    (dayEndMinutes as number) <= (dayStartMinutes as number) ||
    (dayEndMinutes as number) > 1440
  ) {
    return {
      ok: false,
      message: "dayEndMinutes must be an integer greater than dayStartMinutes and at most 1440",
    };
  }

  if (!(ALLOWED_SLOT_MINUTES as readonly unknown[]).includes(slotMinutes)) {
    return { ok: false, message: `slotMinutes must be one of ${ALLOWED_SLOT_MINUTES.join(", ")}` };
  }
  if (((dayEndMinutes as number) - (dayStartMinutes as number)) % (slotMinutes as number) !== 0) {
    return {
      ok: false,
      message: "The time window (dayEndMinutes - dayStartMinutes) must be a multiple of slotMinutes",
    };
  }

  if (!isValidTimezone(timezone)) {
    return { ok: false, message: "timezone must be a valid IANA time zone name" };
  }

  return {
    ok: true,
    value: {
      dates: [...(dates as string[])].sort(),
      dayStartMinutes: dayStartMinutes as number,
      dayEndMinutes: dayEndMinutes as number,
      slotMinutes: slotMinutes as number,
      timezone: timezone as string,
    },
  };
}

/**
 * Validate a user's two availability lists against the event's slots.
 * A missing list counts as empty. On success both lists are de-duplicated and
 * put in slot order.
 */
export function validateAvailabilityInput(
  slots: string[],
  optimal: unknown,
  couldWork: unknown
): ValidationResult<{ optimal: string[]; couldWork: string[] }> {
  const opt = optimal === undefined || optimal === null ? [] : optimal;
  const could = couldWork === undefined || couldWork === null ? [] : couldWork;

  if (!Array.isArray(opt) || !opt.every((k) => typeof k === "string")) {
    return { ok: false, message: "optimal must be an array of slot keys" };
  }
  if (!Array.isArray(could) || !could.every((k) => typeof k === "string")) {
    return { ok: false, message: "couldWork must be an array of slot keys" };
  }

  const known = new Set(slots);
  for (const key of [...opt, ...could]) {
    if (!known.has(key)) return { ok: false, message: `Unknown slot key: ${key}` };
  }

  const optSet = new Set<string>(opt);
  const couldSet = new Set<string>(could);
  for (const key of couldSet) {
    if (optSet.has(key)) {
      return { ok: false, message: `Slot key is in both optimal and couldWork: ${key}` };
    }
  }

  return {
    ok: true,
    value: {
      optimal: slots.filter((s) => optSet.has(s)),
      couldWork: slots.filter((s) => couldSet.has(s)),
    },
  };
}

/** Sort slot summaries best first: canAttend desc, then optimal count desc, then slot order. */
export function rankSlots(summary: SlotSummary[]): SlotSummary[] {
  return summary
    .map((s, index) => ({ s, index }))
    .sort(
      (a, b) =>
        b.s.canAttend - a.s.canAttend ||
        b.s.optimal.length - a.s.optimal.length ||
        a.index - b.index
    )
    .map(({ s }) => s);
}

/**
 * Build the per-slot summary (one entry per slot, in slot order) and the list
 * of best slots: every slot tied for first place, provided at least one person
 * can attend it. Keys that are not in `slots` are ignored; a key a user put in
 * both lists counts as optimal.
 */
export function computeSummary(
  slots: string[],
  responses: AvailabilityResponse[]
): { summary: SlotSummary[]; best: string[] } {
  const bySlot = new Map<string, SlotSummary>();
  const summary = slots.map((slot) => {
    const entry: SlotSummary = { slot, optimal: [], couldWork: [], canAttend: 0 };
    bySlot.set(slot, entry);
    return entry;
  });

  for (const r of responses) {
    const userId = String(r.userId);
    const optimalKeys = new Set(r.optimal ?? []);
    for (const key of optimalKeys) {
      bySlot.get(key)?.optimal.push(userId);
    }
    for (const key of new Set(r.couldWork ?? [])) {
      if (optimalKeys.has(key)) continue;
      bySlot.get(key)?.couldWork.push(userId);
    }
  }

  for (const entry of summary) {
    entry.canAttend = entry.optimal.length + entry.couldWork.length;
  }

  const ranked = rankSlots(summary);
  const top = ranked[0];
  const best =
    top && top.canAttend >= 1
      ? summary
          .filter(
            (s) => s.canAttend === top.canAttend && s.optimal.length === top.optimal.length
          )
          .map((s) => s.slot)
      : [];

  return { summary, best };
}
