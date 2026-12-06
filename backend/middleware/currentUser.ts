import { Request } from "express";

/**
 * The single place the backend learns who the current user is.
 *
 * For now the client sends its user id in the body (writes) or the query
 * string (reads). A later step will replace this with a signed login cookie;
 * code that needs the current user must call this helper rather than reading
 * `userId` from the request itself.
 */
export function getCurrentUserId(req: Request): string | undefined {
  const raw = req.body?.userId ?? req.query?.userId;
  if (typeof raw === "string") return raw.trim() === "" ? undefined : raw;
  if (typeof raw === "number") return String(raw);
  return undefined;
}
