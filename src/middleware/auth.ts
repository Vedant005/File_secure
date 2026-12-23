import { Request, Response, NextFunction } from "express";
import { verifyToken } from "../utils/jwtToken";

/**
 * Middleware to authenticate user using JWT token
 * @param {Request} req - Express request object
 * @param {Response} res - Express response object
 * @param {NextFunction} next - Callback to pass control to the next middleware
 */
export const authenticateToken = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const authHeader = req.headers["authorization"];
  const token =
    authHeader && authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : undefined;

  if (!token) {
    res.status(401).json({ message: "Access token required" });
    return;
  }

  if (!process.env.JWT_SECRET) {
    res.status(500).json({ message: "JWT Secret not configured" });
    return;
  }

  try {
    const payload = verifyToken(token);
    req.user = { id: payload.id };
    next();
  } catch {
    res.status(403).json({ message: "Invalid or expired token" });
  }
};
