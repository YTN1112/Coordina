import { Request, Response } from 'express';
import express from 'express';
import request from 'supertest';
import * as controller from '../controllers/availabilityController';
import eventRoutes from '../routes/eventRoute';
import Event from '../models/event';
import Availability from '../models/availability';
import Eventtime from '../models/eventtime';
import User from '../models/user';

jest.mock('../models/event');
jest.mock('../models/availability');
jest.mock('../models/eventtime');
jest.mock('../models/user');

const MockedEvent = Event as any;
const MockedAvailability = Availability as any;
const MockedEventtime = Eventtime as any;
const MockedUser = User as any;

const EVENT_ID = '64b000000000000000000001';
const ORGANIZER = '64b0000000000000000000a1';
const ALICE = '64b0000000000000000000a2';
const BOB = '64b0000000000000000000a3';

const SLOTS = ['2026-12-10T09:00', '2026-12-10T09:30', '2026-12-11T09:00', '2026-12-11T09:30'];

const makeEvent = (overrides: Record<string, unknown> = {}) => ({
  _id: EVENT_ID,
  name: 'Lunch',
  status: 'proposed',
  organizerid: ORGANIZER,
  participantsid: [] as string[],
  dates: ['2026-12-11', '2026-12-10'],
  dayStartMinutes: 540,
  dayEndMinutes: 600,
  slotMinutes: 30,
  timezone: 'America/Los_Angeles',
  ...overrides,
});

describe('Availability Controller', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;

  beforeEach(() => {
    jest.clearAllMocks();
    req = { params: { id: EVENT_ID }, query: {}, body: {} };
    res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    MockedEvent.findById = jest.fn();
    MockedEvent.updateOne = jest.fn().mockResolvedValue({});
    MockedAvailability.find = jest.fn();
    MockedAvailability.findOneAndUpdate = jest.fn();
    MockedEventtime.create = jest.fn();
    MockedUser.exists = jest.fn().mockResolvedValue({ _id: ALICE });
  });

  /** Acts as if `attachUser` found a valid session cookie for this user. */
  const signIn = (userId: string) => {
    req.auth = { userId, isGuest: false, expiresAt: new Date(Date.now() + 60 * 60 * 1000) };
  };

  describe('saveAvailability (PUT /:id/availability)', () => {
    it('upserts the availability in slot order and adds the user as participant', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      const saved = { _id: 'av1', eventId: EVENT_ID, userId: ALICE, optimal: [SLOTS[0], SLOTS[2]], couldWork: [SLOTS[1]] };
      MockedAvailability.findOneAndUpdate.mockResolvedValue(saved);
      signIn(ALICE);
      req.body = { optimal: [SLOTS[2], SLOTS[0]], couldWork: [SLOTS[1]] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(MockedEvent.findById).toHaveBeenCalledWith(EVENT_ID);
      expect(MockedAvailability.findOneAndUpdate).toHaveBeenCalledWith(
        { eventId: EVENT_ID, userId: ALICE },
        { $set: { optimal: [SLOTS[0], SLOTS[2]], couldWork: [SLOTS[1]] } },
        expect.objectContaining({ upsert: true, new: true })
      );
      expect(MockedEvent.updateOne).toHaveBeenCalledWith(
        { _id: EVENT_ID },
        { $addToSet: { participantsid: ALICE } }
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(saved);
    });

    it('accepts empty lists (clearing availability)', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      MockedAvailability.findOneAndUpdate.mockResolvedValue({});
      signIn(ALICE);
      req.body = { optimal: [], couldWork: [] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(MockedAvailability.findOneAndUpdate).toHaveBeenCalledWith(
        expect.anything(),
        { $set: { optimal: [], couldWork: [] } },
        expect.anything()
      );
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('does not add the organizer as a participant', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      MockedAvailability.findOneAndUpdate.mockResolvedValue({});
      signIn(ORGANIZER);
      req.body = { optimal: [SLOTS[0]], couldWork: [] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(MockedEvent.updateOne).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('does not re-add an already listed participant (populated or not)', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent({ participantsid: [{ _id: ALICE }, BOB] }));
      MockedAvailability.findOneAndUpdate.mockResolvedValue({});
      signIn(ALICE);
      req.body = { optimal: [], couldWork: [] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(MockedEvent.updateOne).not.toHaveBeenCalled();
    });

    it('reads the user from the query string when not in the body', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      MockedAvailability.findOneAndUpdate.mockResolvedValue({});
      signIn(ALICE);
      req.body = { optimal: [SLOTS[0]], couldWork: [] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(MockedAvailability.findOneAndUpdate).toHaveBeenCalledWith(
        { eventId: EVENT_ID, userId: ALICE },
        expect.anything(),
        expect.anything()
      );
    });

    it('rejects an unknown slot key with 400', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      signIn(ALICE);
      req.body = { optimal: ['2026-12-10T08:30'], couldWork: [] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Unknown slot key: 2026-12-10T08:30' });
      expect(MockedAvailability.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('rejects a key present in both lists with 400', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      signIn(ALICE);
      req.body = { optimal: [SLOTS[1]], couldWork: [SLOTS[1]] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: `Slot key is in both optimal and couldWork: ${SLOTS[1]}`,
      });
    });

    it('rejects any key for an old event without scheduling fields', async () => {
      MockedEvent.findById.mockResolvedValue({
        _id: EVENT_ID,
        organizerid: ORGANIZER,
        eventtimeid: 'time1',
        participantsid: [],
      });
      signIn(ALICE);
      req.body = { optimal: [SLOTS[0]], couldWork: [] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
    });

    it('returns 400 for an invalid event id without touching the database', async () => {
      req.params = { id: 'not-an-id' };
      signIn(ALICE);
      req.body = { optimal: [], couldWork: [] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid event id' });
      expect(MockedEvent.findById).not.toHaveBeenCalled();
    });

    it('returns 401 when not signed in and 400 for an invalid user id', async () => {
      req.body = { optimal: [], couldWork: [] };
      await controller.saveAvailability(req as Request, res as Response);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ message: 'Please sign in' });

      signIn('abc');
      req.body = { optimal: [], couldWork: [] };
      await controller.saveAvailability(req as Request, res as Response);
      expect(res.json).toHaveBeenLastCalledWith({ message: 'Invalid userId' });
      expect(MockedEvent.findById).not.toHaveBeenCalled();
    });

    it('returns 404 when the event does not exist', async () => {
      MockedEvent.findById.mockResolvedValue(null);
      signIn(ALICE);
      req.body = { optimal: [], couldWork: [] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: 'Event not found' });
    });

    it('returns 404 when the user does not exist', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      MockedUser.exists.mockResolvedValue(null);
      signIn(ALICE);
      req.body = { optimal: [], couldWork: [] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: 'User not found' });
      expect(MockedAvailability.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('retries once on a duplicate-key race', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      const dup = Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
      MockedAvailability.findOneAndUpdate.mockRejectedValueOnce(dup).mockResolvedValueOnce({ ok: 1 });
      signIn(ALICE);
      req.body = { optimal: [], couldWork: [] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(MockedAvailability.findOneAndUpdate).toHaveBeenCalledTimes(2);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('returns 500 on database errors', async () => {
      MockedEvent.findById.mockRejectedValue(new Error('Database error'));
      signIn(ALICE);
      req.body = { optimal: [], couldWork: [] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ message: 'Database error' });
    });

    it('returns 400 on Mongoose cast/validation errors', async () => {
      MockedEvent.findById.mockRejectedValue(Object.assign(new Error('Cast to ObjectId failed'), { name: 'CastError' }));
      signIn(ALICE);
      req.body = { optimal: [], couldWork: [] };

      await controller.saveAvailability(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
    });
  });

  describe('getAvailability (GET /:id/availability)', () => {
    const mockFind = (docs: any[]) => {
      const populate = jest.fn().mockResolvedValue(docs);
      MockedAvailability.find.mockReturnValue({ populate });
      return populate;
    };

    it('returns slots, responses, summary, best and totalResponders', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      const populate = mockFind([
        { userId: { _id: ALICE, name: 'Alice' }, optimal: [SLOTS[0], SLOTS[2]], couldWork: [SLOTS[1]] },
        { userId: { _id: BOB, name: 'Bob' }, optimal: [SLOTS[2]], couldWork: [SLOTS[0]] },
      ]);

      await controller.getAvailability(req as Request, res as Response);

      expect(MockedAvailability.find).toHaveBeenCalledWith({ eventId: EVENT_ID });
      expect(populate).toHaveBeenCalledWith('userId', 'name');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        slots: SLOTS,
        responses: [
          { user: { _id: ALICE, name: 'Alice' }, optimal: [SLOTS[0], SLOTS[2]], couldWork: [SLOTS[1]] },
          { user: { _id: BOB, name: 'Bob' }, optimal: [SLOTS[2]], couldWork: [SLOTS[0]] },
        ],
        summary: [
          { slot: SLOTS[0], optimal: [ALICE], couldWork: [BOB], canAttend: 2 },
          { slot: SLOTS[1], optimal: [], couldWork: [ALICE], canAttend: 1 },
          { slot: SLOTS[2], optimal: [ALICE, BOB], couldWork: [], canAttend: 2 },
          { slot: SLOTS[3], optimal: [], couldWork: [], canAttend: 0 },
        ],
        best: [SLOTS[2]],
        totalResponders: 2,
      });
    });

    it('returns an empty result when nobody has responded', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      mockFind([]);

      await controller.getAvailability(req as Request, res as Response);

      const body = (res.json as jest.Mock).mock.calls[0][0];
      expect(body.slots).toEqual(SLOTS);
      expect(body.responses).toEqual([]);
      expect(body.summary).toHaveLength(4);
      expect(body.best).toEqual([]);
      expect(body.totalResponders).toBe(0);
    });

    it('works for old events without scheduling fields', async () => {
      MockedEvent.findById.mockResolvedValue({ _id: EVENT_ID, organizerid: ORGANIZER, eventtimeid: 'time1' });
      mockFind([]);

      await controller.getAvailability(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ slots: [], responses: [], summary: [], best: [], totalResponders: 0 });
    });

    it('copes with a response whose user no longer exists', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      mockFind([{ userId: null, optimal: [], couldWork: [] }]);

      await controller.getAvailability(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(200);
      const body = (res.json as jest.Mock).mock.calls[0][0];
      expect(body.responses[0].user.name).toBeNull();
    });

    it('returns 400 for an invalid id and 404 for a missing event', async () => {
      req.params = { id: '123' };
      await controller.getAvailability(req as Request, res as Response);
      expect(res.status).toHaveBeenCalledWith(400);

      req.params = { id: EVENT_ID };
      MockedEvent.findById.mockResolvedValue(null);
      await controller.getAvailability(req as Request, res as Response);
      expect(res.status).toHaveBeenLastCalledWith(404);
      expect(res.json).toHaveBeenLastCalledWith({ message: 'Event not found' });
    });

    it('returns 500 on database errors', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      MockedAvailability.find.mockReturnValue({ populate: jest.fn().mockRejectedValue(new Error('boom')) });

      await controller.getAvailability(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ message: 'boom' });
    });
  });

  describe('confirmTime (POST /:id/confirm)', () => {
    beforeEach(() => signIn(ORGANIZER));

    const body = {
      slot: SLOTS[2],
      startAt: '2026-12-11T17:00:00.000Z',
      endAt: '2026-12-11T17:30:00.000Z',
    };
    const eventDoc = () => {
      const doc: any = makeEvent();
      doc.save = jest.fn().mockResolvedValue(doc);
      doc.populate = jest.fn().mockResolvedValue(doc);
      return doc;
    };

    it('creates an Eventtime, schedules the event and returns it populated', async () => {
      const doc = eventDoc();
      MockedEvent.findById.mockResolvedValue(doc);
      MockedEventtime.create.mockResolvedValue({ _id: 'et1' });
      req.body = body;

      await controller.confirmTime(req as Request, res as Response);

      expect(MockedEventtime.create).toHaveBeenCalledWith({
        startAt: new Date(body.startAt),
        endAt: new Date(body.endAt),
      });
      expect(doc.eventtimeid).toBe('et1');
      expect(doc.status).toBe('scheduled');
      expect(doc.save).toHaveBeenCalledTimes(1);
      // People are populated with public fields only, never email or Microsoft id.
      expect(doc.populate).toHaveBeenCalledWith([
        { path: 'eventtimeid' },
        { path: 'organizerid', select: 'name isGuest' },
        { path: 'participantsid', select: 'name isGuest' },
      ]);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(doc);
    });

    it('accepts a populated organizer', async () => {
      const doc = eventDoc();
      doc.organizerid = { _id: ORGANIZER, name: 'Org' };
      MockedEvent.findById.mockResolvedValue(doc);
      MockedEventtime.create.mockResolvedValue({ _id: 'et1' });
      req.body = body;

      await controller.confirmTime(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('returns 403 when the user is not the organizer', async () => {
      const doc = eventDoc();
      MockedEvent.findById.mockResolvedValue(doc);
      signIn(ALICE);
      req.body = { ...body };

      await controller.confirmTime(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({ message: 'Only the organizer can confirm a time' });
      expect(MockedEventtime.create).not.toHaveBeenCalled();
      expect(doc.save).not.toHaveBeenCalled();
    });

    it('returns 400 for a slot that is not one of the event slots', async () => {
      MockedEvent.findById.mockResolvedValue(eventDoc());
      req.body = { ...body, slot: '2026-12-11T10:00' };

      await controller.confirmTime(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid slot: 2026-12-11T10:00' });
      expect(MockedEventtime.create).not.toHaveBeenCalled();
    });

    it('returns 400 for a missing slot', async () => {
      MockedEvent.findById.mockResolvedValue(eventDoc());
      const { slot, ...noSlot } = body;
      req.body = noSlot;

      await controller.confirmTime(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
    });

    it('returns 400 for missing, invalid or reversed instants', async () => {
      MockedEvent.findById.mockResolvedValue(eventDoc());

      req.body = { ...body, startAt: undefined };
      await controller.confirmTime(req as Request, res as Response);
      expect(res.json).toHaveBeenLastCalledWith({ message: 'startAt and endAt must be ISO date-time strings' });

      req.body = { ...body, endAt: 'not a date' };
      await controller.confirmTime(req as Request, res as Response);
      expect(res.json).toHaveBeenLastCalledWith({ message: 'startAt and endAt must be ISO date-time strings' });

      req.body = { ...body, endAt: body.startAt };
      await controller.confirmTime(req as Request, res as Response);
      expect(res.json).toHaveBeenLastCalledWith({ message: 'endAt must be after startAt' });

      expect((res.status as jest.Mock).mock.calls.every(([code]) => code === 400)).toBe(true);
      expect(MockedEventtime.create).not.toHaveBeenCalled();
    });

    it('returns 400 for invalid ids, 401 without a user, 404 for a missing event', async () => {
      req.params = { id: 'bad' };
      req.body = body;
      await controller.confirmTime(req as Request, res as Response);
      expect(res.status).toHaveBeenLastCalledWith(400);

      req.params = { id: EVENT_ID };
      req.auth = undefined; // not signed in
      req.body = { ...body };
      await controller.confirmTime(req as Request, res as Response);
      expect(res.status).toHaveBeenLastCalledWith(401);
      expect(res.json).toHaveBeenLastCalledWith({ message: 'Please sign in' });

      signIn(ORGANIZER);
      req.body = body;
      MockedEvent.findById.mockResolvedValue(null);
      await controller.confirmTime(req as Request, res as Response);
      expect(res.status).toHaveBeenLastCalledWith(404);
    });

    it('returns 500 when saving fails', async () => {
      const doc = eventDoc();
      doc.save.mockRejectedValue(new Error('write failed'));
      MockedEvent.findById.mockResolvedValue(doc);
      MockedEventtime.create.mockResolvedValue({ _id: 'et1' });
      req.body = body;

      await controller.confirmTime(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ message: 'write failed' });
    });
  });

  describe('routing', () => {
    const app = express();
    app.use(express.json());
    // Stand-in for attachUser: the real cookie check has its own tests (session.test.ts).
    app.use((req, _res, next) => {
      const userId = req.header('x-test-user');
      if (userId) req.auth = { userId, isGuest: false, expiresAt: new Date(Date.now() + 3600_000) };
      next();
    });
    app.use('/api/events', eventRoutes);

    it('GET /:id/availability reaches the availability handler, not GET /:id', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      MockedAvailability.find.mockReturnValue({ populate: jest.fn().mockResolvedValue([]) });

      const response = await request(app).get(`/api/events/${EVENT_ID}/availability`);

      expect(response.status).toBe(200);
      expect(response.body.slots).toEqual(SLOTS);
      expect(response.body.totalResponders).toBe(0);
    });

    it('PUT /:id/availability saves', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());
      MockedAvailability.findOneAndUpdate.mockResolvedValue({ optimal: [SLOTS[0]], couldWork: [] });

      const response = await request(app)
        .put(`/api/events/${EVENT_ID}/availability`)
        .set('x-test-user', ALICE)
        .send({ optimal: [SLOTS[0]], couldWork: [] });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ optimal: [SLOTS[0]], couldWork: [] });
    });

    it('POST /:id/confirm is routed and enforces the organizer', async () => {
      MockedEvent.findById.mockResolvedValue(makeEvent());

      const response = await request(app)
        .post(`/api/events/${EVENT_ID}/confirm`)
        .set('x-test-user', ALICE)
        .send({ slot: SLOTS[0], startAt: '2026-12-10T17:00:00Z', endAt: '2026-12-10T17:30:00Z' });

      expect(response.status).toBe(403);
    });

    it('invalid ids yield 400, not 500', async () => {
      const response = await request(app).get('/api/events/123/availability');
      expect(response.status).toBe(400);
      expect(response.body).toEqual({ message: 'Invalid event id' });
    });
  });
});
