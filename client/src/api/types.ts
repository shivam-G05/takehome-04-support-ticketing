// Mirrors the API's response shapes. Kept separate from the server on purpose
// so the client and API deploy independently (see decisions).

export type UserRole = "agent" | "supervisor";

export type User = {
  id: number;
  email: string;
  name: string;
  role: UserRole;
};
