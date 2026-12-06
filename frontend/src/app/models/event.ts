import { Eventtime } from './eventtime';
import { User } from './user';

export type EventStatus = 'proposed' | 'scheduled' | 'ongoing' | 'past';

/** The scheduling window an organizer proposes; see docs/availability-design.md. */
export interface ScheduleWindow {
  /** Candidate days as `YYYY-MM-DD`. */
  dates: string[];
  /** Minutes after local midnight (in `timezone`) at which each day's window opens. */
  dayStartMinutes: number;
  /** Minutes after local midnight at which each day's window closes (exclusive). */
  dayEndMinutes: number;
  slotMinutes: number;
  /** IANA timezone name, e.g. `America/Los_Angeles`. */
  timezone: string;
}

export interface Event extends Partial<ScheduleWindow> {
  _id: string;
  name: string;
  eventLink?: string;
  status: EventStatus | string;
  /** Set only once the organizer confirms a time. */
  eventtimeid?: Eventtime | null;
  organizerid: User;
  participantsid: User[];
  location?: string;
  description?: string;
}

/** Body of `POST /api/events` (the current user is added by the service). */
export interface CreateEventRequest {
  name: string;
  description?: string;
  location?: string;
  eventLink?: string;
  dates: string[];
  dayStartMinutes: number;
  dayEndMinutes: number;
  slotMinutes: number;
  timezone: string;
}

/**
 * The scheduling window of a new-style event, or `null` for old events.
 * Detection relies on a non-empty `dates` array: Mongoose fills a default
 * `slotMinutes` on old documents, so that field alone proves nothing.
 */
export function scheduleOf(event: Event | null | undefined): ScheduleWindow | null {
  if (!event || !Array.isArray(event.dates) || event.dates.length === 0) return null;
  const { dayStartMinutes, dayEndMinutes } = event;
  if (typeof dayStartMinutes !== 'number' || typeof dayEndMinutes !== 'number') return null;
  return {
    dates: event.dates,
    dayStartMinutes,
    dayEndMinutes,
    slotMinutes: event.slotMinutes && event.slotMinutes > 0 ? event.slotMinutes : 30,
    timezone: event.timezone || 'UTC',
  };
}
