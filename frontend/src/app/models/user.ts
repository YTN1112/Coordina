export interface User {
  /** MongoDB id; present whenever the user comes from a populated API response. */
  _id?: string;
  name: string;
  userEmail: string;
  userName: string;
  numEvents: string;
  role: UserRole;
}

enum UserRole {
  ORGANIZER = "organizer",
  PARTICIPANT = "participant"
}

export { UserRole };
