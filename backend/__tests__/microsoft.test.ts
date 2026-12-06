import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { MicrosoftTokenError, tenantFromAuthority, verifyMicrosoftIdToken } from '../auth/microsoft';

// Stands in for Microsoft: our own key pair, published as a local key set.
const CLIENT_ID = '09d56e44-fd10-487e-9317-28eb66999f9e';
const TENANT = '4de56939-a91e-4cd1-8285-e289916648ff';
const OTHER_TENANT = '11111111-2222-3333-4444-555555555555';

let privateKey: CryptoKey;
let keys: ReturnType<typeof createLocalJWKSet>;
let strangerKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey as CryptoKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'RS256' };
  keys = createLocalJWKSet({ keys: [jwk] });
  strangerKey = (await generateKeyPair('RS256')).privateKey as CryptoKey;
});

const token = (claims: Record<string, unknown> = {}, opts: { key?: CryptoKey; aud?: string; tid?: string } = {}) => {
  const tid = opts.tid ?? TENANT;
  return new SignJWT({
    tid,
    oid: 'oid-123',
    preferred_username: 'Ana@Example.com',
    name: 'Ana Lopez',
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(`https://login.microsoftonline.com/${tid}/v2.0`)
    .setAudience(opts.aud ?? CLIENT_ID)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(opts.key ?? privateKey);
};

const verify = (idToken: string, tenantId: string | null = TENANT) =>
  verifyMicrosoftIdToken(idToken, { clientId: CLIENT_ID, tenantId, keys });

describe('verifyMicrosoftIdToken', () => {
  it('accepts a valid token and returns the identity', async () => {
    await expect(verify(await token())).resolves.toEqual({
      microsoftId: 'oid-123',
      email: 'ana@example.com',
      name: 'Ana Lopez',
    });
  });

  it('rejects a token signed by someone else', async () => {
    await expect(verify(await token({}, { key: strangerKey }))).rejects.toBeInstanceOf(MicrosoftTokenError);
  });

  it('rejects a token issued for another app (audience)', async () => {
    await expect(verify(await token({}, { aud: 'another-app' }))).rejects.toBeInstanceOf(MicrosoftTokenError);
  });

  it('rejects a token from another tenant when the tenant is pinned', async () => {
    const other = await token({}, { tid: OTHER_TENANT });
    await expect(verify(other)).rejects.toThrow(/wrong tenant/);
    await expect(verify(other, null)).resolves.toMatchObject({ microsoftId: 'oid-123' });
  });

  it('rejects an expired token', async () => {
    const expired = await new SignJWT({ tid: TENANT, oid: 'x', preferred_username: 'a@b.c' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(`https://login.microsoftonline.com/${TENANT}/v2.0`)
      .setAudience(CLIENT_ID)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
      .sign(privateKey);
    await expect(verify(expired)).rejects.toBeInstanceOf(MicrosoftTokenError);
  });

  it('rejects a token without an email', async () => {
    await expect(verify(await token({ preferred_username: undefined }))).rejects.toThrow(/missing/);
  });

  it('rejects garbage', async () => {
    await expect(verify('not-a-jwt')).rejects.toBeInstanceOf(MicrosoftTokenError);
  });
});

describe('tenantFromAuthority', () => {
  it('extracts a tenant GUID', () => {
    expect(tenantFromAuthority(`https://login.microsoftonline.com/${TENANT}`)).toBe(TENANT);
    expect(tenantFromAuthority(`https://login.microsoftonline.com/${TENANT.toUpperCase()}/`)).toBe(TENANT);
  });
  it('returns null for multi-tenant authorities or nothing', () => {
    expect(tenantFromAuthority('https://login.microsoftonline.com/common')).toBeNull();
    expect(tenantFromAuthority(undefined)).toBeNull();
  });
});
