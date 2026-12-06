import { Request, Response } from "express";
import Event from "../models/event";
import { getCurrentUserId, guestExpiry, isInvitedGuest } from "../middleware/currentUser";
import { isObjectIdString, validateSchedulingInput } from "../Services/availabilityService";

// Anyone with an event's link can open it, so people on it are shown by name
// only: never their email address or Microsoft account id.
export const PUBLIC_USER_FIELDS = "name isGuest";

// GET all Events the current user organizes or takes part in
export const getAllEvents = async (req: Request, res: Response) => {
  try {
    const userId = getCurrentUserId(req);
    if (!userId) return res.status(401).json({ message: "Please sign in" });
    const filter = { $or: [{ participantsid: userId }, { organizerid: userId }] };
    const Events = await Event.find(filter)
      .populate("eventtimeid")
      .populate("organizerid", PUBLIC_USER_FIELDS)
      .populate("participantsid", PUBLIC_USER_FIELDS);
    res.json(Events);
  } catch (err:any) {
    res.status(500).json({ message: err.message });
  }
};

// GET Event by ID (the response includes the scheduling fields when present)
export const getEventById = async (req: Request, res: Response) => {
  try {
    const Events = await Event.findById(req.params.id)
      .populate("eventtimeid")
      .populate("organizerid", PUBLIC_USER_FIELDS)
      .populate("participantsid", PUBLIC_USER_FIELDS);
    if (!Events) return res.status(404).json({ message: "Event not found" });
    res.json(Events);
  } catch (err:any) {
    res.status(500).json({ message: err.message });
  }
};

// POST create Event
//
// Body: name, description?, location?, eventLink?, plus the scheduling fields
// dates, dayStartMinutes, dayEndMinutes, slotMinutes?, timezone. The organizer
// is always the signed-in user; organizer or participant ids in the body are
// ignored (people join an event by saving their availability). New events
// start as "proposed" with no eventtimeid: the time is set by POST /:id/confirm.
// Events made by a demo guest expire with the guest. Invited guests cannot
// create events: their data does not expire, so letting them would let anyone
// fill the database without an account.
export const createEvent = async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const { name, eventLink, description, location } = body;
    const organizerid = getCurrentUserId(req);
    if (!organizerid) return res.status(401).json({ message: "Please sign in" });
    if (isInvitedGuest(req)) {
      return res.status(403).json({ message: "Sign in with Microsoft to create your own events" });
    }

    if (typeof name !== "string" || name.trim() === "") {
      return res.status(400).json({ message: "name is required" });
    }
    if (!isObjectIdString(organizerid)) {
      return res.status(400).json({ message: "Invalid user id" });
    }
    const scheduling = validateSchedulingInput(body);
    if (!scheduling.ok) return res.status(400).json({ message: scheduling.message });

    const Events = new Event({
      name: name.trim(),
      eventLink,
      description,
      location,
      status: "proposed",
      organizerid,
      participantsid: [],
      ...scheduling.value,
      expiresAt: guestExpiry(req),
    });
    await Events.save();
    res.status(201).json(Events);
  } catch (err:any) {
    res.status(400).json({ message: err.message });
  }
};
