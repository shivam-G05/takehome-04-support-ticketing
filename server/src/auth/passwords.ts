import bcrypt from "bcryptjs";

const COST = 10;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, COST);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * Compared against when the email doesn't exist, so a login for an unknown
 * email takes as long as one with a wrong password (no user enumeration by timing).
 */
export const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", COST);
