import crypto from "crypto";
import { Request, Response } from "express";
import User from "../models/user";
import Event from "../models/event";
import Eventtime from "../models/eventtime";
import Availability from "../models/availability";
import {
  GUEST_SESSION_MS,
  INVITE_SESSION_MS,
  MEMBER_SESSION_MS,
  clearSessionCookie,
  setSessionCookie,
} from "../auth/session";
import { MicrosoftTokenError, verifyMicrosoftIdToken } from "../auth/microsoft";
import { isObjectIdString, isValidTimezone } from "../Services/availabilityService";
import {
  DEMO_FALLBACK_TIMEZONE,
  DEMO_PERSONAS,
  cleanGuestName,
  demoAvailability,
  demoSchedule,
  guestDisplayName,
  personaEmail,
} from "../Services/demoService";

/** Caps how many demo sandboxes can be created per hour, so a bot cannot fill the free database. */
export const MAX_GUESTS_PER_HOUR = 300;

/** What the browser is told about the signed-in user. */
export function publicUser(user: any) {
  return {
    _id: String(user._id),
    name: user.name,
    isGuest: !!user.isGuest,
    // Guests made before invite links existed have no kind: they were all demo guests.
    ...(user.isGuest ? { guestKind: user.guestKind ?? "demo" } : { userEmail: user.userEmail }),
  };
}

/** Too many guests (of either kind) in the last hour? Protects the free database from bots. */
async function guestLimitReached(now: Date): Promise<boolean> {
  const recentGuests = await User.countDocuments({
    isGuest: true,
    createdAt: { $gte: new Date(now.getTime() - 60 * 60 * 1000) },
  });
  return recentGuests >= MAX_GUESTS_PER_HOUR;
}

// GET /api/auth/me — who am I? 401 if not signed in (or the guest has expired).
export const me = async (req: Request, res: Response) => {
  try {
    if (!req.auth) return res.status(401).json({ message: "Not signed in" });
    const user = await User.findById(req.auth.userId);
    if (!user) {
      clearSessionCookie(res);
      return res.status(401).json({ message: "Not signed in" });
    }
    res.json(publicUser(user));
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

// POST /api/auth/logout
export const logout = (_req: Request, res: Response) => {
  clearSessionCookie(res);
  res.status(204).end();
};

// POST /api/auth/microsoft  Body: { idToken }
// Verifies the Microsoft ID token, finds or creates the user, sets the session cookie.
export const microsoftSignIn = async (req: Request, res: Response) => {
  const idToken = req.body?.idToken;
  if (typeof idToken !== "string" || !idToken) {
    return res.status(400).json({ message: "idToken is required" });
  }
  if (!process.env.CLIENT_ID) {
    return res.status(503).json({ message: "Microsoft sign-in is not configured on this server" });
  }
  try {
    const identity = await verifyMicrosoftIdToken(idToken);

    // Match by Microsoft id first, then by email (users created before this
    // change were stored by email), then create.
    let user =
      (await User.findOne({ microsoftId: identity.microsoftId })) ??
      (await User.findOne({ userEmail: identity.email }));
    if (user) {
      user.microsoftId = identity.microsoftId;
      user.name = identity.name;
      await user.save();
    } else {
      user = await User.create({
        microsoftId: identity.microsoftId,
        userEmail: identity.email,
        userName: identity.email,
        name: identity.name,
      });
    }

    setSessionCookie(res, String(user._id), MEMBER_SESSION_MS);
    res.json(publicUser(user));
  } catch (err: any) {
    if (err instanceof MicrosoftTokenError) return res.status(401).json({ message: err.message });
    res.status(500).json({ message: err.message });
  }
};

/** Finds or creates the five shared demo teammates. */
async function demoPersonas() {
  return Promise.all(
    DEMO_PERSONAS.map(async (p) => {
      const upsert = () =>
        User.findOneAndUpdate(
          { userEmail: personaEmail(p.key) },
          { $setOnInsert: { name: p.name, userEmail: personaEmail(p.key), userName: `demo-${p.key}` } },
          { upsert: true, new: true }
        );
      try {
        return await upsert();
      } catch (err: any) {
        if (err?.code !== 11000) throw err; // two first demos at once raced on the unique email
        return await upsert();
      }
    })
  );
}

// POST /api/auth/guest  Body: { name, eventId }
// For someone who opened an invite link and wants to answer without an
// account. Creates a named guest with no demo sandbox. Their answers stay as
// long as the event does (unless the event is itself a demo event, in which
// case the guest expires with it). They cannot create events.
export const joinAsGuest = async (req: Request, res: Response) => {
  try {
    const name = cleanGuestName(req.body?.name);
    if (!name) return res.status(400).json({ message: "Please enter your name" });
    const eventId = req.body?.eventId;
    if (!isObjectIdString(eventId)) return res.status(400).json({ message: "Invalid event id" });

    const event: any = await Event.findById(eventId);
    if (!event) return res.status(404).json({ message: "This event no longer exists" });

    const now = new Date();
    if (await guestLimitReached(now)) {
      return res.status(429).json({ message: "Too many guests right now. Please try again in a few minutes." });
    }

    const id = crypto.randomBytes(5).toString("hex");
    const guest = await User.create({
      name,
      userEmail: `guest-${id}@invite.coordina.invalid`,
      userName: `guest-${id}`,
      isGuest: true,
      guestKind: "invite",
      ...(event.expiresAt ? { expiresAt: event.expiresAt } : {}),
    });

    // A guest on a demo event only needs to stay signed in as long as that event exists.
    const ttl = event.expiresAt
      ? Math.max(60_000, Math.min(INVITE_SESSION_MS, event.expiresAt.getTime() - now.getTime()))
      : INVITE_SESSION_MS;
    setSessionCookie(res, String(guest._id), ttl, { guest: "invite" });
    res.status(201).json({ user: publicUser(guest), eventId: String(event._id) });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

// POST /api/auth/demo  Body: { timezone? }
// Creates a demo guest with their own pre-filled demo events and signs them in.
// Everything created here expires (and is deleted by MongoDB) after 24 hours.
export const startDemo = async (req: Request, res: Response) => {
  try {
    const now = new Date();
    if (await guestLimitReached(now)) {
      return res.status(429).json({ message: "The demo is busy right now. Please try again in a few minutes." });
    }

    const requested = req.body?.timezone;
    const timezone = isValidTimezone(requested) ? requested : DEMO_FALLBACK_TIMEZONE;
    const expiresAt = new Date(now.getTime() + GUEST_SESSION_MS);

    const personas = await demoPersonas();
    const id = crypto.randomBytes(5).toString("hex");
    const guest = await User.create({
      name: guestDisplayName(undefined, id),
      userEmail: `guest-${id}@demo.coordina.invalid`,
      userName: `guest-${id}`,
      isGuest: true,
      guestKind: "demo",
      expiresAt,
    });

    // 1. The interactive event: still finding a time, organized by the guest.
    const schedule = demoSchedule(timezone, now);
    const event = await Event.create({
      name: "Team offsite planning",
      description:
        "Demo event. Five teammates have already marked when they're free. " +
        "Paint your own availability and watch the best time update, then confirm it.",
      location: "Conference room B / Zoom",
      status: "proposed",
      organizerid: guest._id,
      participantsid: personas.map((p) => p._id),
      ...schedule,
      expiresAt,
    });
    const byPersona = demoAvailability(schedule.dates);
    await Availability.insertMany(
      DEMO_PERSONAS.map((p, i) => ({
        eventId: event._id,
        userId: personas[i]._id,
        ...byPersona[p.key],
        expiresAt,
      }))
    );

    // 2. A finished event, so "Past events" is not empty.
    const kickoffStart = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
    kickoffStart.setUTCMinutes(0, 0, 0);
    const kickoffTime = await Eventtime.create({
      startAt: kickoffStart,
      endAt: new Date(kickoffStart.getTime() + 60 * 60 * 1000),
      expiresAt,
    });
    await Event.create({
      name: "Project kickoff",
      description: "Demo event that has already happened.",
      location: "Zoom",
      status: "scheduled",
      eventtimeid: kickoffTime._id,
      organizerid: personas[0]._id,
      participantsid: [guest._id, ...personas.slice(1).map((p) => p._id)],
      expiresAt,
    });

    setSessionCookie(res, String(guest._id), GUEST_SESSION_MS, { guest: "demo" });
    res.status(201).json({ user: publicUser(guest), eventId: String(event._id) });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};
