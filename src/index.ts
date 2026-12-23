import "dotenv/config";
import express, { NextFunction, Request, Response } from "express";
import multer from "multer";
import authRouter from "./routes/auth";
import fileRouter from "./routes/file";

// Initializing express app
const app = express();
app.use(express.json());

app.use("/auth", authRouter);
app.use("/", fileRouter);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    res.status(status).json({ error: err.message });
    return;
  }

  if (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as { status?: number }).status === 400 &&
    "body" in err
  ) {
    res.status(400).json({ error: "Invalid JSON payload" });
    return;
  }

  console.error("Unhandled server error:", err);
  res.status(500).json({ error: "Internal server error" });
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
