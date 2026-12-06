import { Request, Response } from "express";
import Event from "../models/event";
import Availability from "../models/availability";
import Eventtime from "../models/eventtime";
import User from "../models/user";
import { getCurrentUserId, guestExpiry } from "../middleware/currentUser";
import {
  computeSummary,
  generateSlots,
  isObjectIdString,
  validateAvailabilityInput,
  SchedulingFields,
} from "../Services/availabilityService";
import { PUBLIC_USER_FIELDS } from "./eventController";

const POPULATE_EVENT = [
  { path: "eventtimeid" },
  { path: "organizerid", select: PUBLIC_USER_FIELDS },
  { path: "participantsid", select: PUBLIC_USER_FIELDS },
];

/** Map known Mongoose client errors to 400, everything else to 500. */
function sendError(res: Response, err: any) {
  const clientError = err?.name === "CastError" || err?.name === "ValidationError";
  return res.status(clientError ? 400 : 500).json({ message: err?.message ?? "Server error" });
}

/** Common checks: valid event id, then (optionally) a valid current user id. */
function readIds(req: Request, res: Response, requireUser: boolean) {
  const eventId = req.params.id;
  if (!isObjectIdString(eventId)) {
    res.status(400).json({ message: "Invalid event id" });
    return null;
  }
  const userId = getCurrentUserId(req);
  if (requireUser) {
    if (userId === undefined) {
      res.status(401).json({ message: "Please sign in" });
      return null;
    }
    if (!isObjectIdString(userId)) {
      res.status(400).json({ message: "Invalid userId" });
      return null;
    }
  }
  return { eventId, userId: userId as string };
}

const idOf = (value: any): string => String(value?._id ?? value);

// PUT /api/events/:id/availability
// Body: { optimal: string[], couldWork: string[] } for the signed-in user.
export const saveAvailability = async (req: Request, res: Response) => {
  try {
    const ids = readIds(req, res, true);
    if (!ids) return;
    const { eventId, userId } = ids;

    const event: any = await Event.findById(eventId);
    if (!event) return res.status(404).json({ message: "Event not found" });

    const slots = generateSlots(event as Partial<SchedulingFields>);
    const result = validateAvailabilityInput(slots, req.body?.optimal, req.body?.couldWork);
    if (!result.ok) return res.status(400).json({ message: result.message });

    const userExists = await User.exists({ _id: userId });
    if (!userExists) return res.status(404).json({ message: "User not found" });

    // Availability on a demo event, or saved by a demo guest, expires with it.
    const expiresAt: Date | undefined = event.expiresAt ?? guestExpiry(req);
    const upsert = () =>
      Availability.findOneAndUpdate(
        { eventId, userId },
        {
          $set: {
            optimal: result.value.optimal,
            couldWork: result.value.couldWork,
            ...(expiresAt ? { expiresAt } : {}),
          },
        },
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
      );
    let saved;
    try {
      saved = await upsert();
    } catch (err: any) {
      // Two concurrent first saves can race on the unique index; the retry updates.
      if (err?.code !== 11000) throw err;
      saved = await upsert();
    }

    const isOrganizer = idOf(event.organizerid) === userId;
    const isListed = (event.participantsid ?? []).some((p: any) => idOf(p) === userId);
    if (!isOrganizer && !isListed) {
      await Event.updateOne({ _id: eventId }, { $addToSet: { participantsid: userId } });
    }

    res.status(200).json(saved);
  } catch (err: any) {
    sendError(res, err);
  }
};

// GET /api/events/:id/availability
export const getAvailability = async (req: Request, res: Response) => {
  try {
    const ids = readIds(req, res, false);
    if (!ids) return;
    const { eventId } = ids;

    const event: any = await Event.findById(eventId);
    if (!event) return res.status(404).json({ message: "Event not found" });

    const slots = generateSlots(event as Partial<SchedulingFields>);
    const docs: any[] = await Availability.find({ eventId }).populate("userId", "name");

    const responses = docs.map((doc) => {
      const user = doc.userId;
      return {
        user: { _id: idOf(user), name: user?.name ?? null },
        optimal: [...(doc.optimal ?? [])],
        couldWork: [...(doc.couldWork ?? [])],
      };
    });

    const { summary, best } = computeSummary(
      slots,
      responses.map((r) => ({ userId: r.user._id, optimal: r.optimal, couldWork: r.couldWork }))
    );

    res.status(200).json({ slots, responses, summary, best, totalResponders: responses.length });
  } catch (err: any) {
    sendError(res, err);
  }
};

// POST /api/events/:id/confirm
// Body: { slot, startAt, endAt } with startAt/endAt as ISO instants. Organizer only.
export const confirmTime = async (req: Request, res: Response) => {
  try {
    const ids = readIds(req, res, true);
    if (!ids) return;
    const { eventId, userId } = ids;

    const event: any = await Event.findById(eventId);
    if (!event) return res.status(404).json({ message: "Event not found" });

    if (idOf(event.organizerid) !== userId) {
      return res.status(403).json({ message: "Only the organizer can confirm a time" });
    }

    const { slot, startAt, endAt } = req.body ?? {};
    const slots = generateSlots(event as Partial<SchedulingFields>);
    if (typeof slot !== "string" || !slots.includes(slot)) {
      return res.status(400).json({ message: `Invalid slot: ${String(slot)}` });
    }

    const start = typeof startAt === "string" ? new Date(startAt) : null;
    const end = typeof endAt === "string" ? new Date(endAt) : null;
    if (!start || !end || isNaN(start.getTime()) || isNaN(end.getTime())) {
      return res.status(400).json({ message: "startAt and endAt must be ISO date-time strings" });
    }
    if (end.getTime() <= start.getTime()) {
      return res.status(400).json({ message: "endAt must be after startAt" });
    }

    const eventtime = await Eventtime.create({
      startAt: start,
      endAt: end,
      ...(event.expiresAt ? { expiresAt: event.expiresAt } : {}),
    });
    event.eventtimeid = eventtime._id;
    event.status = "scheduled";
    await event.save();
    await event.populate(POPULATE_EVENT);

    res.status(200).json(event);
  } catch (err: any) {
    sendError(res, err);
  }
};
