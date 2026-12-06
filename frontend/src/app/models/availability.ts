/** A slot key: the slot's start as wall-clock time in the event's timezone, `YYYY-MM-DDTHH:mm`. */
export type SlotKey = string;

export type AvailabilityLevel = 'optimal' | 'couldWork';

/** One user's painted availability, keyed by slot. Absent keys mean "not available". */
export type AvailabilitySelection = Readonly<Record<SlotKey, AvailabilityLevel>>;

export interface AvailabilityUser {
  _id: string;
  name: string | null;
}

export interface AvailabilityResponse {
  user: AvailabilityUser;
  optimal: SlotKey[];
  couldWork: SlotKey[];
}

export interface SlotSummary {
  slot: SlotKey;
  /** User ids. */
  optimal: string[];
  /** User ids. */
  couldWork: string[];
  canAttend: number;
}

/** Response of `GET /api/events/:id/availability`. */
export interface EventAvailability {
  slots: SlotKey[];
  responses: AvailabilityResponse[];
  summary: SlotSummary[];
  best: SlotKey[];
  /** Everyone with an availability document, including people who marked nothing. */
  totalResponders: number;
}

/** Response of `PUT /api/events/:id/availability`. */
export interface AvailabilityDocument {
  _id: string;
  eventId: string;
  userId: string;
  optimal: SlotKey[];
  couldWork: SlotKey[];
}
