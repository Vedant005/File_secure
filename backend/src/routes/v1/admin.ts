import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "../../prisma";
import { adminAuth } from "../../middleware/adminAuth";

const router = Router();

router.use(adminAuth);

router.get("/overview", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [dropCounts, jobCounts, recentJobs, activeKeys, activeWebhooks, activeRequests] =
      await Promise.all([
        prisma.drop.groupBy({ by: ["status"], _count: { status: true } }),
        prisma.job.groupBy({ by: ["status"], _count: { status: true } }),
        prisma.job.findMany({
          orderBy: { id: "desc" },
          take: 30,
          select: {
            id: true,
            job_type: true,
            status: true,
            error_message: true,
            started_at: true,
            completed_at: true,
            drop: { select: { token: true, status: true, size_bytes: true } },
          },
        }),
        prisma.apiKey.count({ where: { revoked_at: null } }),
        prisma.webhook.count({ where: { is_active: true } }),
        prisma.dropRequest.count({ where: { status: "active" } }),
      ]);

    res.json({
      counts: {
        activeApiKeys: activeKeys,
        activeWebhooks,
        activeRequests,
        dropsByStatus: Object.fromEntries(
          dropCounts.map((r) => [r.status, r._count.status])
        ),
        jobsByStatus: Object.fromEntries(
          jobCounts.map((r) => [r.status, r._count.status])
        ),
      },
      recentJobs,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
