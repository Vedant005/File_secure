import { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { sha256Hex, timingSafeEqualHex } from "../services/crypto";
import { AppError } from "./errorHandler";

/**
 * Constant-time check against the configured ADMIN_TOKEN.
 * Fails closed (returns false) when ADMIN_TOKEN is not configured.
 */
export function isValidAdminToken(provided: string | undefined): boolean {
  if (!env.ADMIN_TOKEN || !provided) return false;
  return timingSafeEqualHex(sha256Hex(provided), sha256Hex(env.ADMIN_TOKEN));
}

export function extractBearerToken(req: Request): string | undefined {
  const header = req.headers["authorization"];
  if (!header || !header.startsWith("Bearer ")) return undefined;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : undefined;
}

export function adminAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!env.ADMIN_TOKEN) {
    next(
      new AppError(
        503,
        "Developer console is disabled: set ADMIN_TOKEN in environment variables to enable."
      )
    );
    return;
  }

  const token = extractBearerToken(req);
  if (!isValidAdminToken(token)) {
    next(new AppError(401, "Invalid or missing admin token"));
    return;
  }

  next();
}
