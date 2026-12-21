import { Router, type Request, type Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { runPushScheduler } from "./pushScheduler.service.js";

const router = Router();

const safeEqual = (left: string, right: string): boolean => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};

router.post("/run", async (req: Request, res: Response): Promise<void> => {
  const configuredSecret = String(process.env.PUSH_SCHEDULER_SECRET ?? "").trim();
  if (!configuredSecret) {
    res.status(503).json({ success: false, message: "Push scheduler secret is not configured" });
    return;
  }

  const suppliedSecret = String(req.header("x-pwy-scheduler-secret") ?? "").trim();
  if (!suppliedSecret || !safeEqual(configuredSecret, suppliedSecret)) {
    res.status(401).json({ success: false, message: "Unauthorized scheduler request" });
    return;
  }

  try {
    const result = await runPushScheduler();
    res.status(200).json(result);
  } catch (error) {
    console.error("[PUSH_SCHEDULER] execution failed", error);
    res.status(500).json({ success: false, message: "Push scheduler execution failed" });
  }
});

export default router;
