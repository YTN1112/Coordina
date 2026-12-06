import { Request, Response } from 'express';
import * as userController from '../controllers/userController';
import User from '../models/user';

// Mock the User model
jest.mock('../models/user');
const MockedUser = User as jest.MockedClass<typeof User>;

describe('User Controller', () => {
  let mockRequest: Partial<Request>;
  let mockResponse: Partial<Response>;

  beforeEach(() => {
    mockRequest = {};
    mockResponse = {
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };
    jest.clearAllMocks();
  });

  describe('getUserById', () => {
    it('should return only the public fields of a user', async () => {
      const mockUser = {
        _id: '1',
        name: 'John Doe',
        userEmail: 'john@example.com',
        userName: 'johndoe',
      };
      mockRequest.params = { id: '1' };

      MockedUser.findById = jest.fn().mockResolvedValue(mockUser);

      await userController.getUserById(
        mockRequest as Request,
        mockResponse as Response
      );

      expect(MockedUser.findById).toHaveBeenCalledWith('1');
      // Only public fields: no email or user name.
      expect(mockResponse.json).toHaveBeenCalledWith({ _id: '1', name: 'John Doe', isGuest: false });
    });

    it('should return 404 when user is not found', async () => {
      mockRequest.params = { id: 'nonexistent' };

      MockedUser.findById = jest.fn().mockResolvedValue(null);

      await userController.getUserById(
        mockRequest as Request,
        mockResponse as Response
      );

      expect(mockResponse.status).toHaveBeenCalledWith(404);
      expect(mockResponse.json).toHaveBeenCalledWith({ message: 'User not found' });
    });

    it('should handle errors when fetching user by ID', async () => {
      const error = new Error('Invalid ID format');
      mockRequest.params = { id: 'invalid' };

      MockedUser.findById = jest.fn().mockRejectedValue(error);

      await userController.getUserById(
        mockRequest as Request,
        mockResponse as Response
      );

      expect(mockResponse.status).toHaveBeenCalledWith(500);
      expect(mockResponse.json).toHaveBeenCalledWith({ message: 'Invalid ID format' });
    });
  });

});

