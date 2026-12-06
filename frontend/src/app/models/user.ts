export interface User {
  /** MongoDB id; present whenever the user comes from a populated API response. */
  _id?: string;
  name: string;
  /** True for demo guests and people who answered an invite as a guest. */
  isGuest?: boolean;
  // Not sent by the API for people on an event (only name and isGuest are,
  // since anyone with the link can see them); kept optional for older code.
  userEmail?: string;
  userName?: string;
  numEvents?: string;
  role?: UserRole;
}

enum UserRole {
  ORGANIZER = "organizer",
  PARTICIPANT = "participant"
}

export { UserRole };
