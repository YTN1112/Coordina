import request from 'supertest';
import Event from '../models/event';
import User from '../models/user';
import { SESSION_COOKIE, createSessionToken } from '../auth/session';

// The real app (middleware order, auth, routes, 404s) with the database
// stubbed out: no MongoDB connection, and models are jest mocks.
jest.mock('../configuration/db', () => ({
  __esModule: true,
  default: jest.fn(),
  ensureDbConnection: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../models/user');
jest.mock('../models/event');
jest.mock('../models/eventtime');
jest.mock('../models/availability');

// Imported after the mocks so app.ts picks them up.
import app from '../app';

const MockedEvent = Event as jest.MockedClass<typeof Event>;
const MockedUser = User as jest.MockedClass<typeof User>;

const ALICE = '64b0000000000000000000a2';
const MALLORY = '64b0000000000000000000ff';
const cookieFor = (userId: string) =>
  `${SESSION_COOKIE}=${createSessionToken(userId, 60 * 60 * 1000)}`;

/** Event.find(...).populate().populate().populate() resolving to `events`. */
const mockFind = (events: unknown[]) => {
  const query: any = { populate: jest.fn(() => query), then: (r: any, j: any) => Promise.resolve(events).then(r, j) };
  MockedEvent.find = jest.fn().mockReturnValue(query);
};

describe('API routes (real app, stubbed database)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('GET / describes the API', async () => {
    const response = await request(app).get('/');
    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('message', 'Welcome to Coordina API');
  });

  describe('authentication', () => {
    it.each([
      ['GET', '/api/events'],
      ['POST', '/api/events'],
      ['GET', '/api/events/64b000000000000000000001/availability'],
      ['PUT', '/api/events/64b000000000000000000001/availability'],
      ['POST', '/api/events/64b000000000000000000001/confirm'],
      ['GET', '/api/users/64b0000000000000000000a2'],
    ])('%s %s returns 401 without a session', async (method, path) => {
      const response = await (request(app) as any)[method.toLowerCase()](path).send({ userId: ALICE });
      expect(response.status).toBe(401);
      expect(response.body).toEqual({ message: 'Please sign in' });
    });

    it('rejects a tampered session cookie', async () => {
      const [payload, signature] = createSessionToken(ALICE, 60_000).split('.');
      const forgedPayload = Buffer.from(JSON.stringify({ uid: MALLORY, exp: Date.now() + 60_000 })).toString('base64url');
      const response = await request(app)
        .get('/api/events')
        .set('Cookie', `${SESSION_COOKIE}=${forgedPayload}.${signature}`);
      expect(payload).not.toBe(forgedPayload);
      expect(response.status).toBe(401);
    });

    it('lists only the signed-in user\'s events, ignoring a userId in the query', async () => {
      mockFind([]);
      const response = await request(app)
        .get(`/api/events?userId=${MALLORY}`)
        .set('Cookie', cookieFor(ALICE));
      expect(response.status).toBe(200);
      expect(MockedEvent.find).toHaveBeenCalledWith({
        $or: [{ participantsid: ALICE }, { organizerid: ALICE }],
      });
    });

    it('creates events for the signed-in user, ignoring userId/organizerid in the body', async () => {
      const save = jest.fn().mockResolvedValue(undefined);
      (MockedEvent as unknown as jest.Mock).mockImplementation((data: any) => ({ ...data, save }));
      const response = await request(app)
        .post('/api/events')
        .set('Cookie', cookieFor(ALICE))
        .send({
          name: 'Lunch',
          userId: MALLORY,
          organizerid: MALLORY,
          dates: ['2026-12-10'],
          dayStartMinutes: 540,
          dayEndMinutes: 600,
          timezone: 'America/Los_Angeles',
        });
      expect(response.status).toBe(201);
      expect(MockedEvent).toHaveBeenCalledWith(expect.objectContaining({ organizerid: ALICE }));
    });
  });

  describe('auth routes', () => {
    it('GET /api/auth/me returns 401 without a session', async () => {
      const response = await request(app).get('/api/auth/me');
      expect(response.status).toBe(401);
    });

    it('GET /api/auth/me returns the signed-in user without private fields', async () => {
      MockedUser.findById = jest.fn().mockResolvedValue({ _id: ALICE, name: 'Alice', userEmail: 'a@x.com', isGuest: false });
      const response = await request(app).get('/api/auth/me').set('Cookie', cookieFor(ALICE));
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ _id: ALICE, name: 'Alice', isGuest: false, userEmail: 'a@x.com' });
    });

    it('GET /api/auth/me clears the cookie when the user no longer exists (expired guest)', async () => {
      MockedUser.findById = jest.fn().mockResolvedValue(null);
      const response = await request(app).get('/api/auth/me').set('Cookie', cookieFor(ALICE));
      expect(response.status).toBe(401);
      expect(String(response.headers['set-cookie'])).toContain(`${SESSION_COOKIE}=;`);
    });

    it('POST /api/auth/logout clears the session cookie', async () => {
      const response = await request(app).post('/api/auth/logout').set('Cookie', cookieFor(ALICE));
      expect(response.status).toBe(204);
      expect(String(response.headers['set-cookie'])).toContain(`${SESSION_COOKIE}=;`);
    });

    it('POST /api/auth/microsoft requires an idToken', async () => {
      const response = await request(app).post('/api/auth/microsoft').send({});
      expect(response.status).toBe(400);
    });

    it('GET /api/auth/me tells the browser which kind of guest this is', async () => {
      MockedUser.findById = jest.fn().mockResolvedValue({ _id: ALICE, name: 'Ana', isGuest: true, guestKind: 'invite', userEmail: 'guest-1@invite.coordina.invalid' });
      const response = await request(app).get('/api/auth/me').set('Cookie', cookieFor(ALICE));
      expect(response.body).toEqual({ _id: ALICE, name: 'Ana', isGuest: true, guestKind: 'invite' });
    });
  });

  describe('POST /api/auth/guest (answering an invite link without an account)', () => {
    const EVENT = '64b000000000000000000001';
    const GUEST = '64b0000000000000000000b1';
    const guestCookie = (res: request.Response) => String(res.headers['set-cookie']);

    beforeEach(() => {
      MockedUser.countDocuments = jest.fn().mockResolvedValue(0);
      MockedUser.create = jest.fn().mockImplementation(async (doc: any) => ({ _id: GUEST, ...doc }));
      MockedEvent.findById = jest.fn().mockResolvedValue({ _id: EVENT });
    });

    it('creates a named invite guest with no expiry and no demo sandbox', async () => {
      const response = await request(app).post('/api/auth/guest').send({ name: '  Ana  Ruiz ', eventId: EVENT });
      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        user: { _id: GUEST, name: 'Ana Ruiz', isGuest: true, guestKind: 'invite' },
        eventId: EVENT,
      });
      const created = (MockedUser.create as jest.Mock).mock.calls[0][0];
      expect(created).toMatchObject({ name: 'Ana Ruiz', isGuest: true, guestKind: 'invite' });
      expect(created).not.toHaveProperty('expiresAt');
      expect(MockedEvent.create).not.toHaveBeenCalled();
      expect(guestCookie(response)).toContain(`${SESSION_COOKIE}=`);
      expect(guestCookie(response)).toContain('HttpOnly');
    });

    it('makes a guest on a demo event expire with that event', async () => {
      const eventExpiry = new Date(Date.now() + 3 * 60 * 60 * 1000);
      MockedEvent.findById = jest.fn().mockResolvedValue({ _id: EVENT, expiresAt: eventExpiry });
      const response = await request(app).post('/api/auth/guest').send({ name: 'Ana', eventId: EVENT });
      expect(response.status).toBe(201);
      expect((MockedUser.create as jest.Mock).mock.calls[0][0].expiresAt).toEqual(eventExpiry);
    });

    it.each([
      [{ eventId: EVENT }, 400],
      [{ name: '   ', eventId: EVENT }, 400],
      [{ name: 'Ana', eventId: 'not-an-id' }, 400],
    ])('rejects %j with %i', async (body, status) => {
      const response = await request(app).post('/api/auth/guest').send(body);
      expect(response.status).toBe(status);
      expect(MockedUser.create).not.toHaveBeenCalled();
    });

    it('returns 404 when the event does not exist', async () => {
      MockedEvent.findById = jest.fn().mockResolvedValue(null);
      const response = await request(app).post('/api/auth/guest').send({ name: 'Ana', eventId: EVENT });
      expect(response.status).toBe(404);
      expect(MockedUser.create).not.toHaveBeenCalled();
    });

    it('shares the hourly guest cap with the demo', async () => {
      MockedUser.countDocuments = jest.fn().mockResolvedValue(300);
      const response = await request(app).post('/api/auth/guest').send({ name: 'Ana', eventId: EVENT });
      expect(response.status).toBe(429);
      expect(MockedUser.create).not.toHaveBeenCalled();
    });

    it('does not let an invite guest create events', async () => {
      const cookie = `${SESSION_COOKIE}=${createSessionToken(GUEST, 60_000, { guest: 'invite' })}`;
      const response = await request(app)
        .post('/api/events')
        .set('Cookie', cookie)
        .send({ name: 'Spam', dates: ['2026-12-10'], dayStartMinutes: 540, dayEndMinutes: 600, timezone: 'UTC' });
      expect(response.status).toBe(403);
      expect(response.body).toEqual({ message: 'Sign in with Microsoft to create your own events' });
    });
  });

  describe('removed routes', () => {
    it.each([
      ['GET', '/api/users'], // would list every user's email
      ['POST', '/api/users'], // accounts are created only by signing in
      ['POST', '/api/users/sync'], // replaced by POST /api/auth/microsoft
      ['GET', '/api/eventtimes'], // unused; times are set by POST /api/events/:id/confirm
      ['POST', '/api/eventtimes'], // let anyone store records that never expire
    ])('%s %s no longer exists', async (method, path) => {
      const response = await (request(app) as any)[method.toLowerCase()](path).set('Cookie', cookieFor(ALICE)).send({});
      expect(response.status).toBe(404);
    });
  });

  it('returns 404 JSON for unknown routes', async () => {
    const response = await request(app).get('/api/unknown');
    expect(response.status).toBe(404);
    expect(response.body).toHaveProperty('error', 'Route not found');
  });
});
