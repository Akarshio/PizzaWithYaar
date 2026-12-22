import type { Request, Response } from "express";
import { dispatchAlertOutbox } from "./orderAlertOutbox.service.js";
import { sweepPendingAlertTasks } from "./cloudTasks.service.js";

export const dispatchInternalAlertController = async (req: Request, res: Response): Promise<void> => {
  const outboxId = typeof req.body?.outboxId === "string" ? req.body.outboxId.trim() : "";
  const generation = Number(req.body?.generation);
  if (!outboxId || !Number.isInteger(generation) || generation < 1) {
    res.status(400).json({ success: false, message: "Invalid alert task payload" });
    return;
  }
  const result = await dispatchAlertOutbox(outboxId, generation);
  res.status(200).json({ success: true, data: result });
};

export const sweepInternalAlertsController = async (_req: Request, res: Response): Promise<void> => {
  const enqueued = await sweepPendingAlertTasks();
  res.status(200).json({ success: true, data: { enqueued } });
};
