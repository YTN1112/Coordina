import {
  createSessionToken,
  readCookie,
  sessionSecret,
  verifySessionToken,
} from '../auth/session';

const SECRET = 'test-secret-that-is-long-enough';
const USER = '64b0000000000000000000a2';

describe('session tokens', () => {
  it('round-trips the user id and guest flag', () => {
    const now = 1_000_000;
    const token = createSessionToken(USER, 60_000, { guest: true, secret: SECRET, now });
    expect(verifySessionToken(token, SECRET, now + 1)).toEqual({
      userId: USER,
      isGuest: true,
      guestKind: 'demo',
      expiresAt: new Date(now + 60_000),
    });
    const member = createSessionToken(USER, 60_000, { secret: SECRET, now });
    expect(verifySessionToken(member, SECRET, now)).toEqual({
      userId: USER,
      isGuest: false,
      expiresAt: new Date(now + 60_000),
    });
  });

  it('records which kind of guest the session belongs to', () => {
    const now = 1_000_000;
    const demo = createSessionToken(USER, 60_000, { guest: 'demo', secret: SECRET, now });
    const invite = createSessionToken(USER, 60_000, { guest: 'invite', secret: SECRET, now });
    expect(verifySessionToken(demo, SECRET, now)?.guestKind).toBe('demo');
    expect(verifySessionToken(invite, SECRET, now)).toMatchObject({ isGuest: true, guestKind: 'invite' });
  });

  it('rejects expired tokens', () => {
    const token = createSessionToken(USER, 60_000, { secret: SECRET, now: 0 });
    expect(verifySessionToken(token, SECRET, 60_000)).toBeNull();
  });

  it('rejects a token signed with another secret', () => {
    const token = createSessionToken(USER, 60_000, { secret: 'some-other-secret-value' });
    expect(verifySessionToken(token, SECRET)).toBeNull();
  });

  it('rejects an edited payload (the signature no longer matches)', () => {
    const token = createSessionToken(USER, 60_000, { secret: SECRET });
    const [, signature] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ uid: 'someone-else', exp: Date.now() + 60_000 })).toString('base64url');
    expect(verifySessionToken(`${forged}.${signature}`, SECRET)).toBeNull();
  });

  it.each([undefined, '', 'garbage', 'a.b.c', '.sig', 'payload.'])('rejects malformed token %p', (token) => {
    expect(verifySessionToken(token as string | undefined, SECRET)).toBeNull();
  });
});

describe('readCookie', () => {
  it('finds a cookie among several', () => {
    expect(readCookie('a=1; coordina_session=abc.def; b=2', 'coordina_session')).toBe('abc.def');
  });
  it('returns undefined when absent or the header is missing', () => {
    expect(readCookie('a=1', 'coordina_session')).toBeUndefined();
    expect(readCookie(undefined, 'coordina_session')).toBeUndefined();
  });
  it('does not match a cookie whose name only ends with the wanted name', () => {
    expect(readCookie('xcoordina_session=evil', 'coordina_session')).toBeUndefined();
  });
});

describe('sessionSecret', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('uses SESSION_SECRET when it is long enough', () => {
    process.env.SESSION_SECRET = SECRET;
    expect(sessionSecret()).toBe(SECRET);
  });

  it('refuses to run in production without a real secret', () => {
    delete process.env.SESSION_SECRET;
    process.env.NODE_ENV = 'production';
    expect(() => sessionSecret()).toThrow(/SESSION_SECRET/);
    process.env.SESSION_SECRET = 'change-this-to-a-long-random-secret'; // the .env.example placeholder
    expect(() => sessionSecret()).toThrow(/SESSION_SECRET/);
  });

  it('falls back to a development secret locally', () => {
    delete process.env.SESSION_SECRET;
    process.env.NODE_ENV = 'test';
    delete process.env.VERCEL;
    expect(sessionSecret()).toMatch(/local-dev/);
  });
});
