import { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { prisma } from "../prisma";
import { sha256Hex } from "../services/crypto";
import { extractBearerToken, isValidAdminToken } from "./adminAuth";
import { AppError } from "./errorHandler";

export const API_KEY_SCOPES = [
  "drops:write",
  "drops:read",
  "drops:delete",
  "crypto:use",
  "webhooks:manage",
  "requests:manage",
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/**
 * Authorizes a request using either ADMIN_TOKEN or a non-revoked scoped ApiKey.
 * Fails closed with 503 if neither ADMIN_TOKEN nor a valid API key is present when unconfigured.
 */
export function requireApiKeyOrAdmin(scope: ApiKeyScope) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        if (!env.ADMIN_TOKEN) {
          throw new AppError(
            503,
            "Authentication required: configure ADMIN_TOKEN to manage API keys and webhooks."
          );
        }
        throw new AppError(401, "Bearer token required");
      }

      if (isValidAdminToken(token)) {
        next();
        return;
      }

      const keyHash = sha256Hex(token);
      const apiKey = await prisma.apiKey.findUnique({
        where: { key_hash: keyHash },
        select: { id: true, scopes: true, revoked_at: true },
      });

      if (!apiKey || apiKey.revoked_at !== null) {
        throw new AppError(401, "Invalid or revoked API key");
      }

      if (!apiKey.scopes.includes(scope) && !apiKey.scopes.includes("*")) {
        throw new AppError(403, `API key missing required scope: ${scope}`);
      }

      // Fire-and-forget last_used_at update
      void prisma.apiKey
        .update({
          where: { id: apiKey.id },
          data: { last_used_at: new Date() },
        })
        .catch(() => undefined);

      next();
    } catch (err) {
      next(err);
    }
  };
}
