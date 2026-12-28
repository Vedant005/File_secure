import express from "express";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import helmet from "helmet";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env";
import dropsRouter from "./routes/v1/drops";
import cryptoRouter from "./routes/v1/crypto";
import webhooksRouter from "./routes/v1/webhooks";
import apiKeysRouter from "./routes/v1/apiKeys";
import requestsRouter from "./routes/v1/requests";
import adminRouter from "./routes/v1/admin";
import p2pRouter from "./routes/v1/p2p";
import healthRouter from "./routes/v1/health";
import { openApiSpec } from "./docs/openapi";
import { errorHandler } from "./middleware/errorHandler";
import { attachSignalingServer } from "./services/signaling";
import { connection, dropQueue } from "./jobs/queue";
import { prisma } from "./prisma";

export const app = express();

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        mediaSrc: ["'self'", "blob:"],
        frameSrc: ["'self'", "blob:"],
        connectSrc: ["'self'", "ws:", "wss:", "https:"],
        workerSrc: ["'self'", "blob:"],
      },
    },
  })
);

const allowedOrigins = env.CORS_ORIGIN
  ? env.CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean)
  : [];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins.length === 0) {
        return callback(null, env.NODE_ENV !== "production");
      }
      if (allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error("Origin not allowed by CORS"));
    },
    exposedHeaders: [
      "X-Original-Filename",
      "X-SHA256-Hash",
      "X-SHA256-Plaintext",
      "X-Encryption-Format",
      "X-Drop-Burned",
    ],
  })
);

app.use(express.json({ limit: "2mb" }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});

app.use("/api/", apiLimiter);

// Versioned public API
app.use("/api/v1/health", healthRouter);
app.use("/api/v1/drops", dropsRouter);
app.use("/api/v1/crypto", cryptoRouter);
app.use("/api/v1/webhooks", webhooksRouter);
app.use("/api/v1/api-keys", apiKeysRouter);
app.use("/api/v1/requests", requestsRouter);
app.use("/api/v1/admin", adminRouter);
app.use("/api/v1/p2p", p2pRouter);

// Interactive Swagger UI
app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));

// Static React SPA (frontend/dist)
const frontendDistCandidates = [
  path.resolve(__dirname, "../../frontend/dist"),
  path.resolve(process.cwd(), "../frontend/dist"),
  path.resolve(process.cwd(), "frontend/dist"),
];
const frontendDist =
  frontendDistCandidates.find((p) => fs.existsSync(p)) ?? frontendDistCandidates[0];

if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  // Express 5-safe SPA fallback middleware
  app.use((req, res, next) => {
    if (req.method !== "GET") return next();
    if (req.path.startsWith("/api/") || req.path.startsWith("/docs") || req.path === "/ws") {
      return next();
    }
    res.sendFile(path.join(frontendDist, "index.html"));
  });
}

// Centralized error handler (must be last)
app.use(errorHandler);

if (require.main === module) {
  const server = http.createServer(app);
  const signaling = attachSignalingServer(server);

  server.listen(env.PORT, () => {
    console.log(`File_secure API running on http://localhost:${env.PORT}`);
    console.log(`WebSocket P2P signaling at ws://localhost:${env.PORT}/ws`);
    console.log(`Swagger API docs at http://localhost:${env.PORT}/docs`);
  });

  const shutdown = async () => {
    await signaling.close().catch(() => undefined);
    server.close();
    await dropQueue.close().catch(() => undefined);
    connection.disconnect();
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
