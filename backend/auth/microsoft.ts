import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";

/**
 * Verifies a Microsoft (Entra ID) ID token sent by the browser after it signs
 * in with MSAL.
 *
 * The token is a JWT signed by Microsoft. Checking the signature against
 * Microsoft's published keys, the audience (our app's client id) and the
 * issuer proves the token really came from Microsoft for this app, so the
 * name and email inside it can be trusted. The browser could otherwise claim
 * to be anyone.
 */

const MS_KEYS_URL = "https://login.microsoftonline.com/common/discovery/v2.0/keys";
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface MicrosoftIdentity {
  microsoftId: string; // `oid`: the user's stable id in their tenant
  email: string;
  name: string;
}

// Created once and reused: jose caches the downloaded keys.
let remoteKeys: JWTVerifyGetKey | null = null;
const microsoftKeys = (): JWTVerifyGetKey =>
  (remoteKeys ??= createRemoteJWKSet(new URL(MS_KEYS_URL)));

/** Tenant id from AUTHORITY (https://login.microsoftonline.com/<tenant-id>), if it is a GUID. */
export function tenantFromAuthority(authority: string | undefined): string | null {
  const last = authority?.replace(/\/+$/, "").split("/").pop();
  return last && GUID_RE.test(last) ? last.toLowerCase() : null;
}

export class MicrosoftTokenError extends Error {}

export async function verifyMicrosoftIdToken(
  idToken: string,
  options: {
    clientId?: string;
    tenantId?: string | null;
    keys?: JWTVerifyGetKey;
  } = {}
): Promise<MicrosoftIdentity> {
  const clientId = options.clientId ?? process.env.CLIENT_ID;
  if (!clientId) throw new Error("CLIENT_ID is not configured");
  const tenantId =
    options.tenantId !== undefined ? options.tenantId : tenantFromAuthority(process.env.AUTHORITY);

  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(idToken, options.keys ?? microsoftKeys(), {
      audience: clientId,
      algorithms: ["RS256"],
      clockTolerance: 60,
    }));
  } catch (err) {
    throw new MicrosoftTokenError(`Invalid Microsoft token: ${(err as Error).message}`);
  }

  const tid = String(payload.tid ?? "").toLowerCase();
  if (!GUID_RE.test(tid) || payload.iss !== `https://login.microsoftonline.com/${tid}/v2.0`) {
    throw new MicrosoftTokenError("Invalid Microsoft token: unexpected issuer");
  }
  if (tenantId && tid !== tenantId) {
    throw new MicrosoftTokenError("Invalid Microsoft token: wrong tenant");
  }

  const microsoftId = String(payload.oid ?? payload.sub ?? "");
  const email = String(payload.preferred_username ?? payload.email ?? "").toLowerCase();
  if (!microsoftId || !email) {
    throw new MicrosoftTokenError("Invalid Microsoft token: missing user id or email");
  }
  const name = typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : email;
  return { microsoftId, email, name };
}
