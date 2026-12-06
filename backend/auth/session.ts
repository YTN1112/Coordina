import crypto from "crypto";
import type { CookieOptions, Request, RequestHandler, Response } from "express";

/**
 * Signed session cookie.
 *
 * The cookie holds `<payload>.<signature>`, where payload is base64url JSON
 * `{ uid, exp }` and signature is an HMAC-SHA256 of the payload made with
 * SESSION_SECRET. The browser can read and send it but cannot change it: any
 * edit breaks the signature. Nothing is stored on the server, so it works on
 * serverless hosting where memory is not shared between requests.
 */

export const SESSION_COOKIE = "coordina_session";
export const MEMBER_SESSION_MS = 7 * 24 * 60 * 60 * 1000;
export const GUEST_SESSION_MS = 24 * 60 * 60 * 1000;
/** Someone who answered an invite as a guest stays signed in this long (their answers stay longer). */
export const INVITE_SESSION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Two kinds of guest:
 * - "demo": clicked "Try the demo"; gets a sandbox, and everything they do is deleted after 24h.
 * - "invite": opened someone's invite link and answered under their name; no sandbox, their
 *   answers stay as long as the event does, and they cannot create events.
 */
export type GuestKind = "demo" | "invite";
const GUEST_CODES: Record<GuestKind, number> = { demo: 1, invite: 2 };

const DEV_FALLBACK_SECRET = "coordina-local-dev-secret-do-not-use-in-production";

export const isProduction = () =>
  process.env.NODE_ENV === "production" || process.env.VERCEL === "1";

/** The signing key. Refuses to run in production without a real secret. */
export function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 16 && secret !== "change-this-to-a-long-random-secret") {
    return secret;
  }
  if (isProduction()) {
    throw new Error("SESSION_SECRET must be set to a long random value in production");
  }
  return DEV_FALLBACK_SECRET;
}

const sign = (payload: string, secret: string) =>
  crypto.createHmac("sha256", secret).update(payload).digest("base64url");

export interface SessionInfo {
  userId: string;
  isGuest: boolean;
  /** Which kind of guest; absent for members. A guest without it is treated as "demo". */
  guestKind?: GuestKind;
  /** When the session ends; for demo guests this is also when their data is deleted. */
  expiresAt: Date;
}

export function createSessionToken(
  userId: string,
  ttlMs: number,
  options: { guest?: boolean | GuestKind; secret?: string; now?: number } = {}
): string {
  const now = options.now ?? Date.now();
  const body: Record<string, unknown> = { uid: userId, exp: now + ttlMs };
  if (options.guest) body.g = GUEST_CODES[options.guest === true ? "demo" : options.guest];
  const payload = Buffer.from(JSON.stringify(body)).toString("base64url");
  return `${payload}.${sign(payload, options.secret ?? sessionSecret())}`;
}

/** Returns the session if the token is authentic and unexpired, otherwise null. */
export function verifySessionToken(
  token: string | undefined,
  secret = sessionSecret(),
  now = Date.now()
): SessionInfo | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return null;
  const payload = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(sign(payload, secret));
  // Constant-time comparison, so response timing reveals nothing about the signature.
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const { uid, exp, g } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof uid !== "string" || typeof exp !== "number" || exp <= now) return null;
    const guestKind = g === GUEST_CODES.demo ? "demo" : g === GUEST_CODES.invite ? "invite" : undefined;
    return {
      userId: uid,
      isGuest: !!guestKind,
      ...(guestKind ? { guestKind } : {}),
      expiresAt: new Date(exp),
    };
  } catch {
    return null;
  }
}

/** Minimal Cookie header parser (avoids a dependency for one cookie). */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

const cookieOptions = (): CookieOptions => ({
  httpOnly: true, // page scripts cannot read it, so an XSS bug cannot steal it
  secure: isProduction(), // HTTPS only in production
  sameSite: "lax", // not sent on cross-site POSTs, which blocks CSRF
  path: "/",
});

export function setSessionCookie(
  res: Response,
  userId: string,
  ttlMs: number,
  options: { guest?: boolean | GuestKind } = {}
): void {
  res.cookie(SESSION_COOKIE, createSessionToken(userId, ttlMs, options), {
    ...cookieOptions(),
    maxAge: ttlMs,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}

declare global {
  namespace Express {
    interface Request {
      /** Set by `attachUser` when the request carries a valid session cookie. */
      auth?: SessionInfo;
    }
  }
}

/** Reads the session cookie, if any, and records who the user is on `req.auth`. */
export const attachUser: RequestHandler = (req, _res, next) => {
  try {
    const session = verifySessionToken(readCookie(req.headers.cookie, SESSION_COOKIE));
    if (session) req.auth = session;
    next();
  } catch (err) {
    next(err); // e.g. missing SESSION_SECRET in production
  }
};

/** Rejects the request with 401 unless `attachUser` found a valid session. */
export const requireAuth: RequestHandler = (req: Request, res, next) => {
  if (!req.auth) {
    res.status(401).json({ message: "Please sign in" });
    return;
  }
  next();
};
