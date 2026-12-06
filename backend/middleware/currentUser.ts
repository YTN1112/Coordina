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

/**
 * For a demo guest, when their data should be deleted (the end of their
 * session); undefined for real users, whose data never expires.
 */
export function guestExpiry(req: Request): Date | undefined {
  return req.auth?.isGuest ? req.auth.expiresAt : undefined;
}
