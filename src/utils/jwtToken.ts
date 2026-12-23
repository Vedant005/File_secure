import jwt, { JwtPayload } from "jsonwebtoken";

// JWT token generation and verification helpers

export interface AuthTokenPayload extends JwtPayload {
  id: number;
}

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET environment variable is not configured");
  }
  return secret;
}

export function generateToken(userId: number): string {
  return jwt.sign({ id: userId }, getJwtSecret(), {
    expiresIn: "1d",
  });
}

export function verifyToken(token: string): AuthTokenPayload {
  const decoded = jwt.verify(token, getJwtSecret());
  if (
    typeof decoded !== "object" ||
    decoded === null ||
    typeof (decoded as JwtPayload).id !== "number"
  ) {
    throw new Error("Invalid token payload");
  }
  return decoded as AuthTokenPayload;
}
