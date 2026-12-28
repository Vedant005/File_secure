import { Router, Request, Response } from "express";
import { prisma } from "../../prisma";
import { connection } from "../../jobs/queue";

const router = Router();

router.get("/", async (_req: Request, res: Response) => {
  let dbOk = false;
  let redisOk = false;

  try {
    await prisma.$queryRaw`SELECT 1`;
    dbOk = true;
  } catch {
    dbOk = false;
  }

  try {
    const pong = await connection.ping();
    redisOk = pong === "PONG";
  } catch {
    redisOk = false;
  }

  const ok = dbOk && redisOk;
  res.status(ok ? 200 : 503).json({
    status: ok ? "ok" : "degraded",
    postgres: dbOk ? "up" : "down",
    redis: redisOk ? "up" : "down",
    timestamp: new Date().toISOString(),
  });
});

export default router;
