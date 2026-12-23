import express from "express";
import * as path from "path";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env";
import dropsRouter from "./routes/v1/drops";
import cryptoRouter from "./routes/v1/crypto";
import webhooksRouter from "./routes/v1/webhooks";
import healthRouter from "./routes/v1/health";
import { openApiSpec } from "./docs/openapi";

export const app = express();

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
      },
    },
  })
);
app.use(cors());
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

// Interactive Swagger UI
app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));

// Static Zero-Signup Web UI
const publicDir = path.resolve(process.cwd(), "public");
app.use(express.static(publicDir));

// Public Share Link page
app.get("/s/:token", (_req, res) => {
  res.sendFile(path.join(publicDir, "share.html"));
});

if (require.main === module) {
  app.listen(env.PORT, () => {
    console.log(`File_secure running on http://localhost:${env.PORT}`);
    console.log(`Swagger API docs at http://localhost:${env.PORT}/docs`);
  });
}
