import { Request } from "express";

/**
 * The single place the backend learns who the current user is.
 *
 * The identity comes only from the signed session cookie (see
 * auth/session.ts, which sets `req.auth`). Anything the client puts in the
 * body or query string, such as a `userId` field, is ignored, so one user
 * cannot act as another.
 */
export function getCurrentUserId(req: Request): string | undefined {
  return req.auth?.userId;
}

/** True for "Try the demo" guests (a guest whose kind is unknown counts as one). */
export function isDemoGuest(req: Request): boolean {
  return !!req.auth?.isGuest && req.auth.guestKind !== "invite";
}

/** True for someone who answered an invite link as a guest. */
export function isInvitedGuest(req: Request): boolean {
  return !!req.auth?.isGuest && req.auth.guestKind === "invite";
}

/**
 * For a demo guest, when their data should be deleted (the end of their
 * session); undefined for members and invited guests, whose data stays.
 */
export function guestExpiry(req: Request): Date | undefined {
  return isDemoGuest(req) ? req.auth!.expiresAt : undefined;
}
