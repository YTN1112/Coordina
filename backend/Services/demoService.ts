/**
 * Pure logic for the "Try the demo" sandbox: which days the demo event
 * covers and when each fake teammate is free. No Express or Mongoose here.
 *
 * Each visitor gets a fresh copy of the demo event (they are its organizer),
 * pre-filled with five teammates' availability. The rules below give one clear
 * best block (day 3, 10:30–12:00, everyone can attend) plus enough variety that
 * the heatmap is interesting, and the visitor's own painting visibly moves the
 * best time.
 */
import { generateSlots } from "./availabilityService";

export const DEMO_DAY_START = 9 * 60; // 9:00
export const DEMO_DAY_END = 17 * 60; // 17:00
export const DEMO_SLOT_MINUTES = 30;
export const DEMO_DAY_COUNT = 5;
export const DEMO_FALLBACK_TIMEZONE = "America/Los_Angeles";

export interface DemoPersona {
  key: string;
  name: string;
}

export const DEMO_PERSONAS: readonly DemoPersona[] = [
  { key: "maya", name: "Maya Chen" },
  { key: "leo", name: "Leo Martins" },
  { key: "priya", name: "Priya Shah" },
  { key: "sam", name: "Sam Okafor" },
  { key: "jordan", name: "Jordan Lee" },
];

/** Demo personas use the reserved `.invalid` domain so they can never be real addresses. */
export const personaEmail = (key: string) => `${key}@demo.coordina.invalid`;

export const GUEST_NAME_MAX = 40;

/**
 * The display name for a new guest. Someone opening an invite link can type
 * their name so the organizer sees who answered; otherwise "Guest AB12".
 * Control characters are removed and whitespace collapsed; the name is only
 * ever rendered as text, so nothing else needs escaping.
 */
export function guestDisplayName(requested: unknown, fallbackId: string): string {
  return cleanGuestName(requested) || `Guest ${fallbackId.slice(0, 4).toUpperCase()}`;
}

/** The cleaned name, or "" if nothing usable was given. */
export function cleanGuestName(requested: unknown): string {
  if (typeof requested !== "string") return "";
  return requested
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, GUEST_NAME_MAX)
    .trim();
}

interface Rule {
  persona: string;
  level: "optimal" | "couldWork";
  days: number[]; // indexes into the demo's dates
  from: number; // minutes after midnight, inclusive
  to: number; // exclusive
}

const h = (hours: number) => hours * 60;

export const DEMO_RULES: readonly Rule[] = [
  { persona: "maya", level: "optimal", days: [0, 1, 2], from: h(9), to: h(12) },
  { persona: "maya", level: "couldWork", days: [1, 3], from: h(13), to: h(15) },
  { persona: "leo", level: "optimal", days: [1, 2, 3], from: h(13), to: h(17) },
  { persona: "leo", level: "couldWork", days: [2], from: h(10), to: h(12) },
  { persona: "priya", level: "optimal", days: [2, 4], from: h(10), to: h(14) },
  { persona: "priya", level: "couldWork", days: [0, 1], from: h(9), to: h(11) },
  { persona: "sam", level: "couldWork", days: [2], from: h(9), to: h(12) },
  { persona: "sam", level: "couldWork", days: [2], from: h(13), to: h(17) },
  { persona: "sam", level: "optimal", days: [3], from: h(14), to: h(16) },
  { persona: "jordan", level: "optimal", days: [2], from: h(10.5), to: h(12) },
  { persona: "jordan", level: "optimal", days: [1], from: h(13), to: h(15) },
  { persona: "jordan", level: "couldWork", days: [3], from: h(15), to: h(17) },
];

/** Today's date (`YYYY-MM-DD`) as the wall clock reads in `timeZone`. */
export function todayInTimezone(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** The next `count` weekdays strictly after `todayIso`. */
export function nextWeekdays(todayIso: string, count: number): string[] {
  const [y, m, d] = todayIso.split("-").map(Number);
  const cursor = new Date(Date.UTC(y, m - 1, d));
  const days: string[] = [];
  while (days.length < count) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(cursor.toISOString().slice(0, 10));
  }
  return days;
}

/** The scheduling fields for a demo event starting after today in `timeZone`. */
export function demoSchedule(timeZone: string, now: Date = new Date()) {
  return {
    dates: nextWeekdays(todayInTimezone(timeZone, now), DEMO_DAY_COUNT),
    dayStartMinutes: DEMO_DAY_START,
    dayEndMinutes: DEMO_DAY_END,
    slotMinutes: DEMO_SLOT_MINUTES,
    timezone: timeZone,
  };
}

/**
 * Each persona's availability for the given demo dates, as slot keys.
 * Where a persona's rules overlap, Optimal wins.
 */
export function demoAvailability(
  dates: string[]
): Record<string, { optimal: string[]; couldWork: string[] }> {
  const schedule = {
    dates,
    dayStartMinutes: DEMO_DAY_START,
    dayEndMinutes: DEMO_DAY_END,
    slotMinutes: DEMO_SLOT_MINUTES,
  };
  const slots = generateSlots(schedule);
  const sorted = [...dates].sort();

  const result: Record<string, { optimal: string[]; couldWork: string[] }> = {};
  for (const persona of DEMO_PERSONAS) {
    const optimal = new Set<string>();
    const couldWork = new Set<string>();
    for (const rule of DEMO_RULES.filter((r) => r.persona === persona.key)) {
      for (const dayIndex of rule.days) {
        const date = sorted[dayIndex];
        if (!date) continue;
        for (const slot of slots) {
          if (!slot.startsWith(date)) continue;
          const [hh, mm] = slot.slice(11).split(":").map(Number);
          const minutes = hh * 60 + mm;
          if (minutes >= rule.from && minutes < rule.to) {
            (rule.level === "optimal" ? optimal : couldWork).add(slot);
          }
        }
      }
    }
    for (const slot of optimal) couldWork.delete(slot);
    result[persona.key] = {
      optimal: slots.filter((s) => optimal.has(s)),
      couldWork: slots.filter((s) => couldWork.has(s)),
    };
  }
  return result;
}
