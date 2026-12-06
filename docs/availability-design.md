# Availability feature — shared design

Coordina works like when2meet: an organizer proposes candidate days and a daily
time window, everyone paints when they are free, and the overlap reveals the
best time. This document is the contract between the backend, the frontend and
the deployment work. If you need to deviate from it, say so in your report
rather than changing it silently.

## Slots

An event is divided into fixed-length slots. A slot is identified by a **slot
key**: the slot's start as wall-clock time in the event's timezone, formatted
`YYYY-MM-DDTHH:mm` (for example `2026-12-10T09:30`). Slot keys are plain
strings; neither side converts them to `Date` except when confirming a time.

Slot generation (identical on backend and frontend):

```
for each date in event.dates (sorted ascending):
  for m = event.dayStartMinutes; m < event.dayEndMinutes; m += event.slotMinutes:
    key = `${date}T${pad2(floor(m / 60))}:${pad2(m % 60)}`
```

## Availability levels

| Level | Meaning | UI colour |
|---|---|---|
| `optimal` | Works best for me | green |
| `couldWork` | I can make it if needed | yellow |
| (absent) | Not available | none |

A slot key may appear in at most one of a user's two lists.

## Best time

For each slot, `canAttend = optimal.length + couldWork.length` (counting
users). Rank slots by `canAttend` descending, then by `optimal.length`
descending. `best` is every slot tied for first place, provided its `canAttend`
is at least 1; otherwise `best` is empty.

## Data model (MongoDB / Mongoose)

### Event (changed)

Existing fields stay. Changes:

- `eventtimeid` becomes **optional**. It is set only when the organizer
  confirms a time. Existing events that already have one keep working.
- `status` keeps its enum; a new event starts as `proposed` and becomes
  `scheduled` on confirmation.
- New scheduling fields, all optional at the schema level so old documents stay
  valid, but required by `POST /api/events` for new events:

| Field | Type | Rule |
|---|---|---|
| `dates` | `string[]` | 1–14 unique `YYYY-MM-DD` values |
| `dayStartMinutes` | number | 0–1439, minutes after local midnight |
| `dayEndMinutes` | number | > `dayStartMinutes`, ≤ 1440 |
| `slotMinutes` | number | one of 15, 30, 60; default 30; `(end - start) % slotMinutes === 0` |
| `timezone` | string | IANA name such as `America/Los_Angeles` |

### Availability (rewritten)

One document per user per event, replacing the unused per-slot model:

| Field | Type |
|---|---|
| `eventId` | ObjectId → `Event`, required |
| `userId` | ObjectId → `User`, required |
| `optimal` | `string[]` of slot keys |
| `couldWork` | `string[]` of slot keys |

Unique index on `{ eventId, userId }`. Timestamps on.

## Who is the current user

The backend reads the current user through one helper,
`backend/middleware/currentUser.ts`, exporting
`getCurrentUserId(req: Request): string | undefined`. It returns the user from
the signed, httpOnly session cookie (`backend/auth/session.ts`), which is set
by `POST /api/auth/demo` (guest) or `POST /api/auth/microsoft` (verified
Microsoft ID token). A `userId` sent in a body or query string is ignored.
All `/api` routes except `/api/auth/*` return `401` without a session.

Where the API sections below mention `userId` in a request body, read it as
"the signed-in user"; clients no longer send it.

## API

All routes live under the existing events router (`/api/events`), so
`server.ts` does not change for this feature.

### `POST /api/events` (extended)

Body: `name`, `description?`, `location?`, `eventLink?`, `dates`,
`dayStartMinutes`, `dayEndMinutes`, `slotMinutes?`, `timezone`, plus the
current user (via the helper) as organizer. Responds `201` with the event.
Responds `400` with `{ message }` on validation failure.

### `GET /api/events/:id`

Unchanged, but the response now includes the scheduling fields.

### `PUT /api/events/:id/availability`

Body: `{ userId, optimal: string[], couldWork: string[] }`. Replaces the
current user's availability for the event (upsert). Rejects with `400` any
unknown slot key or any key present in both lists. Adds the user to
`participantsid` if they are not the organizer and not already listed.
Responds `200` with the saved availability document.

### `GET /api/events/:id/availability`

Responds `200`:

```json
{
  "slots": ["2026-12-10T09:00", "..."],
  "responses": [
    { "user": { "_id": "…", "name": "Ana" }, "optimal": ["…"], "couldWork": ["…"] }
  ],
  "summary": [
    { "slot": "2026-12-10T09:00", "optimal": ["userId"], "couldWork": ["userId"], "canAttend": 2 }
  ],
  "best": ["2026-12-10T14:00"],
  "totalResponders": 5
}
```

`summary` has one entry per slot, in slot order.

### `POST /api/events/:id/confirm`

Body: `{ userId, slot, startAt, endAt }` where `startAt`/`endAt` are ISO
instants the browser computed from the slot and timezone. Only the organizer
may confirm (`403` otherwise). `slot` must be a valid slot key (`400`
otherwise). Creates an `Eventtime`, sets `eventtimeid`, sets `status` to
`scheduled`, and responds `200` with the populated event.

## Frontend behaviour

- **Create Event** page at `/create` (the home page already links there):
  name, description, location, a multi-day date picker, start and end time,
  slot length. The timezone comes from the browser. On success, navigate to
  the event page.
- **Event page** (`/event/:id`):
  - *Your availability* grid (days as columns, times as rows). Paint by
    pressing and dragging; a toggle picks **Optimal**, **Could work** or
    **Erase**. Use pointer events so touch screens work. Save to the API
    (debounced autosave or a Save button).
  - *Group availability* heatmap beside it: shade by `canAttend`, mark the
    `best` slots clearly, and show who is free (split by level) on hover or
    tap.
  - When the user is the organizer and the event is `proposed`, offer
    **Confirm this time** for a selected slot (defaulting to the best one).
  - Once `scheduled`, show the confirmed time prominently.
- Upcoming/Past lists and the detail page must not crash on events without
  `eventtimeid`. Proposed events appear under Upcoming as "Finding a time".
