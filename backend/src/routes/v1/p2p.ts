import { Router, Request, Response } from "express";
import { env } from "../../config/env";

const router = Router();

interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/**
 * Returns WebRTC STUN/TURN configuration for direct P2P transfers.
 */
router.get("/config", (_req: Request, res: Response) => {
  const iceServers: IceServerConfig[] = [];
  const stuns = env.STUN_URLS.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (stuns.length > 0) {
    iceServers.push({ urls: stuns });
  }

  if (env.TURN_URL) {
    const turnEntry: IceServerConfig = { urls: env.TURN_URL.trim() };
    if (env.TURN_USERNAME) turnEntry.username = env.TURN_USERNAME;
    if (env.TURN_CREDENTIAL) turnEntry.credential = env.TURN_CREDENTIAL;
    iceServers.push(turnEntry);
  }

  res.json({
    signalingPath: "/ws",
    iceServers,
    turnEnabled: Boolean(env.TURN_URL),
  });
});

export default router;
