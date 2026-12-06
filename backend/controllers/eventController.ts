import { Request, Response } from "express";
import Event from "../models/event";
import { getCurrentUserId } from "../middleware/currentUser";
import { isObjectIdString, validateSchedulingInput } from "../Services/availabilityService";

// GET all Events
export const getAllEvents = async (req: Request, res: Response) => {
  try {
    const userId = getCurrentUserId(req);
    const filter = userId ? { $or: [{ participantsid: userId }, { organizerid: userId }] } : {};
    const Events = await Event.find(filter) // where user Id matches
      .populate("eventtimeid")
      .populate("organizerid")
      .populate("participantsid");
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
      .populate("organizerid")
      .populate("participantsid");
    if (!Events) return res.status(404).json({ message: "Event not found" });
    res.json(Events);
  } catch (err:any) {
    res.status(500).json({ message: err.message });
  }
};

// POST create Event
//
// Body: name, description?, location?, eventLink?, participantsid?, plus the
// scheduling fields dates, dayStartMinutes, dayEndMinutes, slotMinutes?,
// timezone. The organizer is the current user; an explicit `organizerid` in
// the body is still accepted as a fallback. New events always start as
// "proposed" with no eventtimeid: the time is set by POST /:id/confirm.
export const createEvent = async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const { name, eventLink, description, location, participantsid } = body;
    const organizerid = getCurrentUserId(req) ?? body.organizerid;

    if (typeof name !== "string" || name.trim() === "") {
      return res.status(400).json({ message: "name is required" });
    }
    if (!isObjectIdString(organizerid)) {
      return res.status(400).json({ message: "A valid userId (the organizer) is required" });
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
      participantsid,
      ...scheduling.value,
    });
    await Events.save();
    res.status(201).json(Events);
  } catch (err:any) {
    res.status(400).json({ message: err.message });
  }
};
