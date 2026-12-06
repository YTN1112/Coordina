import { Request, Response } from 'express';
import * as eventController from '../controllers/eventController';
import Event from '../models/event';

// Mock the Event model
jest.mock('../models/event');
const MockedEvent = Event as jest.MockedClass<typeof Event>;

describe('Event Controller', () => {
  let mockRequest: Partial<Request>;
  let mockResponse: Partial<Response>;

  // The signed-in user, as attachUser would set it from the session cookie.
  const SIGNED_IN = '507f1f77bcf86cd799439012';
  const session = (userId = SIGNED_IN, isGuest = false) => ({
    userId,
    isGuest,
    expiresAt: new Date('2030-01-01T00:00:00Z'),
  });

  beforeEach(() => {
    mockRequest = { auth: session() };
    mockResponse = {
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };
    jest.clearAllMocks();
  });

  describe('getAllEvents', () => {
    it('should return all events with populated fields', async () => {
      const mockEvents = [
        {
          _id: '1',
          name: 'Team Meeting',
          eventLink: 'https://example.com/meeting',
          eventtimeid: { _id: 'time1', startAt: new Date(), endAt: new Date() },
          organizerid: { _id: 'user1', name: 'Organizer' },
          participantsid: [{ _id: 'user2', name: 'Participant' }],
        },
      ];

      const populateMock = jest.fn().mockResolvedValue(mockEvents);
      const mockQuery = {
        populate: jest.fn().mockReturnValue({ populate: jest.fn().mockReturnValue({ populate: populateMock }) }),
      };
      MockedEvent.find = jest.fn().mockReturnValue(mockQuery);

      await eventController.getAllEvents(
        mockRequest as Request,
        mockResponse as Response
      );

      expect(MockedEvent.find).toHaveBeenCalledTimes(1);
      expect(mockResponse.json).toHaveBeenCalledWith(mockEvents);
    });

    it('should handle errors when fetching events', async () => {
      const error = new Error('Database error');
      const populateMock = jest.fn().mockRejectedValue(error);
      const mockQuery = {
        populate: jest.fn().mockReturnValue({ populate: jest.fn().mockReturnValue({ populate: populateMock }) }),
      };
      MockedEvent.find = jest.fn().mockReturnValue(mockQuery);

      await eventController.getAllEvents(
        mockRequest as Request,
        mockResponse as Response
      );

      expect(mockResponse.status).toHaveBeenCalledWith(500);
      expect(mockResponse.json).toHaveBeenCalledWith({ message: 'Database error' });
    });
  });

  describe('getEventById', () => {
    it('should return an event by ID successfully', async () => {
      const mockEvent = {
        _id: '1',
        name: 'Team Meeting',
        eventLink: 'https://example.com/meeting',
        eventtimeid: { _id: 'time1' },
        organizerid: { _id: 'user1' },
        participantsid: [],
      };
      mockRequest.params = { id: '1' };

      const populateMock = jest.fn().mockResolvedValue(mockEvent);
      const mockQuery = {
        populate: jest.fn().mockReturnValue({ populate: jest.fn().mockReturnValue({ populate: populateMock }) }),
      };
      MockedEvent.findById = jest.fn().mockReturnValue(mockQuery);

      await eventController.getEventById(
        mockRequest as Request,
        mockResponse as Response
      );

      expect(MockedEvent.findById).toHaveBeenCalledWith('1');
      expect(mockResponse.json).toHaveBeenCalledWith(mockEvent);
    });

    it('should return 404 when event is not found', async () => {
      mockRequest.params = { id: 'nonexistent' };

      const populateMock = jest.fn().mockResolvedValue(null);
      const mockQuery = {
        populate: jest.fn().mockReturnValue({ populate: jest.fn().mockReturnValue({ populate: populateMock }) }),
      };
      MockedEvent.findById = jest.fn().mockReturnValue(mockQuery);

      await eventController.getEventById(
        mockRequest as Request,
        mockResponse as Response
      );

      expect(mockResponse.status).toHaveBeenCalledWith(404);
      expect(mockResponse.json).toHaveBeenCalledWith({ message: 'Event not found' });
    });

    it('should handle errors when fetching event by ID', async () => {
      const error = new Error('Invalid ID format');
      mockRequest.params = { id: 'invalid' };

      const populateMock = jest.fn().mockRejectedValue(error);
      const mockQuery = {
        populate: jest.fn().mockReturnValue({ populate: jest.fn().mockReturnValue({ populate: populateMock }) }),
      };
      MockedEvent.findById = jest.fn().mockReturnValue(mockQuery);

      await eventController.getEventById(
        mockRequest as Request,
        mockResponse as Response
      );

      expect(mockResponse.status).toHaveBeenCalledWith(500);
      expect(mockResponse.json).toHaveBeenCalledWith({ message: 'Invalid ID format' });
    });
  });

  describe('createEvent', () => {
    // POST /api/events now requires the scheduling fields (docs/availability-design.md);
    // new events always start as "proposed" without an eventtimeid.
    const organizer = SIGNED_IN;
    const scheduling = {
      dates: ['2026-12-11', '2026-12-10'],
      dayStartMinutes: 540,
      dayEndMinutes: 720,
      slotMinutes: 30,
      timezone: 'America/Los_Angeles',
    };

    const mockConstructorWithSave = (saveMock: jest.Mock) => {
      (MockedEvent as jest.MockedClass<typeof Event>).mockImplementation(
        (data: any) => ({ ...data, save: saveMock } as any)
      );
    };

    it('should create an event successfully', async () => {
      mockRequest.body = {
        name: 'Team Meeting',
        eventLink: 'https://example.com/meeting',
        organizerid: '507f1f77bcf86cd799439099', // ignored
        participantsid: ['user2'], // ignored
        ...scheduling,
      };
      const saveMock = jest.fn().mockResolvedValue(undefined);
      mockConstructorWithSave(saveMock);

      await eventController.createEvent(mockRequest as Request, mockResponse as Response);

      expect(MockedEvent).toHaveBeenCalledWith({
        name: 'Team Meeting',
        eventLink: 'https://example.com/meeting',
        status: 'proposed',
        organizerid: organizer, // always the signed-in user
        participantsid: [],
        ...scheduling,
        dates: ['2026-12-10', '2026-12-11'], // sorted
        expiresAt: undefined, // real users' events never expire
      });
      expect(saveMock).toHaveBeenCalledTimes(1);
      expect(mockResponse.status).toHaveBeenCalledWith(201);
      expect(mockResponse.json).toHaveBeenCalled();
    });

    it('should make events created by a demo guest expire with the guest', async () => {
      mockRequest.auth = session(SIGNED_IN, true);
      mockRequest.body = { name: 'Lunch', ...scheduling };
      mockConstructorWithSave(jest.fn().mockResolvedValue(undefined));

      await eventController.createEvent(mockRequest as Request, mockResponse as Response);

      expect(MockedEvent).toHaveBeenCalledWith(
        expect.objectContaining({ organizerid: SIGNED_IN, expiresAt: new Date('2030-01-01T00:00:00Z') })
      );
      expect(mockResponse.status).toHaveBeenCalledWith(201);
    });

    it('should default slotMinutes to 30 and ignore eventtimeid/status in the body', async () => {
      const { slotMinutes, ...noSlot } = scheduling;
      mockRequest.body = {
        name: 'Lunch',
        eventtimeid: '507f1f77bcf86cd799439011',
        status: 'scheduled',
        ...noSlot,
      };
      mockConstructorWithSave(jest.fn().mockResolvedValue(undefined));

      await eventController.createEvent(mockRequest as Request, mockResponse as Response);

      const arg = (MockedEvent as unknown as jest.Mock).mock.calls[0][0];
      expect(arg.slotMinutes).toBe(30);
      expect(arg.status).toBe('proposed');
      expect(arg.eventtimeid).toBeUndefined();
    });

    it('should reject a missing name with 400', async () => {
      mockRequest.body = { eventLink: 'https://example.com/meeting', ...scheduling };

      await eventController.createEvent(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(400);
      expect(mockResponse.json).toHaveBeenCalledWith({ message: 'name is required' });
      expect(MockedEvent).not.toHaveBeenCalled();
    });

    it('should require a signed-in user (401) with a valid id (400)', async () => {
      mockRequest.auth = undefined;
      mockRequest.body = { name: 'Lunch', ...scheduling };
      await eventController.createEvent(mockRequest as Request, mockResponse as Response);
      expect(mockResponse.status).toHaveBeenCalledWith(401);
      expect(mockResponse.json).toHaveBeenCalledWith({ message: 'Please sign in' });

      mockRequest.auth = session('user1');
      await eventController.createEvent(mockRequest as Request, mockResponse as Response);
      expect(mockResponse.status).toHaveBeenLastCalledWith(400);
      expect(mockResponse.json).toHaveBeenLastCalledWith({ message: 'Invalid user id' });
      expect(MockedEvent).not.toHaveBeenCalled();
    });

    it('should reject missing scheduling fields with 400', async () => {
      mockRequest.body = { name: 'Lunch' };

      await eventController.createEvent(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(400);
      expect(mockResponse.json).toHaveBeenCalledWith({
        message: 'dates must be an array of YYYY-MM-DD strings',
      });
      expect(MockedEvent).not.toHaveBeenCalled();
    });

    it('should reject an invalid time window with 400', async () => {
      mockRequest.body = {
        name: 'Lunch',
        ...scheduling,
        dayStartMinutes: 600,
        dayEndMinutes: 540,
      };

      await eventController.createEvent(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(400);
      expect(MockedEvent).not.toHaveBeenCalled();
    });

    it('should handle model errors thrown when building the event', async () => {
      const error = new Error('Event validation failed: name is required');
      mockRequest.body = { name: 'Lunch', ...scheduling };

      (MockedEvent as jest.MockedClass<typeof Event>).mockImplementation(() => {
        throw error;
      });

      await eventController.createEvent(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(400);
      expect(mockResponse.json).toHaveBeenCalledWith({
        message: 'Event validation failed: name is required',
      });
    });

    it('should handle save errors', async () => {
      const error = new Error('Event validation failed: organizerid is required');
      mockRequest.body = { name: 'Lunch', ...scheduling };
      mockConstructorWithSave(jest.fn().mockRejectedValue(error));

      await eventController.createEvent(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(400);
      expect(mockResponse.json).toHaveBeenCalledWith({
        message: 'Event validation failed: organizerid is required',
      });
    });
  });

  describe('getEventById with a proposed event (no eventtimeid)', () => {
    it('should return the event including its scheduling fields', async () => {
      const mockEvent = {
        _id: '1',
        name: 'Lunch',
        status: 'proposed',
        organizerid: { _id: 'user1' },
        participantsid: [],
        dates: ['2026-12-10'],
        dayStartMinutes: 540,
        dayEndMinutes: 600,
        slotMinutes: 30,
        timezone: 'UTC',
      };
      mockRequest.params = { id: '1' };
      const populateMock = jest.fn().mockResolvedValue(mockEvent);
      MockedEvent.findById = jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({ populate: jest.fn().mockReturnValue({ populate: populateMock }) }),
      });

      await eventController.getEventById(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.json).toHaveBeenCalledWith(mockEvent);
    });
  });
});
