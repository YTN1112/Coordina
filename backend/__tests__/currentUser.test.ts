import { Request } from 'express';
import { guestExpiry, isDemoGuest, isInvitedGuest } from '../middleware/currentUser';
import { SessionInfo } from '../auth/session';

const END = new Date('2030-01-01T00:00:00Z');
const req = (auth?: Partial<SessionInfo>) =>
  ({ auth: auth && { userId: 'u1', isGuest: false, expiresAt: END, ...auth } }) as unknown as Request;

describe('guest kinds', () => {
  it('a demo guest is deleted when their session ends', () => {
    const demo = req({ isGuest: true, guestKind: 'demo' });
    expect(isDemoGuest(demo)).toBe(true);
    expect(isInvitedGuest(demo)).toBe(false);
    expect(guestExpiry(demo)).toEqual(END);
  });

  it('treats a guest with no recorded kind as a demo guest', () => {
    expect(guestExpiry(req({ isGuest: true }))).toEqual(END);
  });

  it("an invited guest's answers do not expire", () => {
    const invite = req({ isGuest: true, guestKind: 'invite' });
    expect(isInvitedGuest(invite)).toBe(true);
    expect(isDemoGuest(invite)).toBe(false);
    expect(guestExpiry(invite)).toBeUndefined();
  });

  it('members and signed-out requests have no expiry', () => {
    expect(guestExpiry(req({}))).toBeUndefined();
    expect(guestExpiry(req())).toBeUndefined();
  });
});
