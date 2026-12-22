import crypto from "node:crypto";
import { GoogleAuth, OAuth2Client } from "google-auth-library";
import type { Request, Response, NextFunction } from "express";
import { AlertOutbox } from "./alertOutbox.model.js";

const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
const verifier = new OAuth2Client();
const MAX_OUTBOX_ATTEMPTS = 8;

const getTaskConfig = () => {
  const project = process.env.GOOGLE_CLOUD_PROJECT || process.env.GCP_PROJECT_ID;
  const location = process.env.CLOUD_TASKS_LOCATION || "asia-south1";
  const queue = process.env.ORDER_ALERT_TASK_QUEUE || "pwy-order-alerts";
  const serviceUrl = process.env.CLOUD_RUN_SERVICE_URL?.replace(/\/$/, "");
  const serviceAccount = process.env.ORDER_ALERT_TASK_SERVICE_ACCOUNT;
  const audience = process.env.ORDER_ALERT_TASK_OIDC_AUDIENCE || serviceUrl;
  if (!project || !serviceUrl || !serviceAccount || !audience) return null;
  return { project, location, queue, serviceUrl, serviceAccount, audience };
};

const taskNameFor = (id: string, generation: number) => {
  const digest = crypto.createHash("sha256").update(id).digest("hex").slice(0, 32);
  return `alert-${digest}-g${generation}`;
};

export const enqueueAlertTask = async (outboxId: string): Promise<boolean> => {
  const config = getTaskConfig();
  if (!config) {
    console.warn("[ORDER_ALERT_TASKS] Cloud Tasks config incomplete; outbox remains pending");
    return false;
  }
  const row = await AlertOutbox.findById(outboxId).lean();
  if (!row || row.status !== "PENDING") return false;
  const taskName = taskNameFor(String(row._id), Number(row.taskGeneration || 1));
  const parent = `projects/${config.project}/locations/${config.location}/queues/${config.queue}`;
  const taskPath = `${parent}/tasks/${taskName}`;
  const payload = Buffer.from(JSON.stringify({ outboxId: String(row._id), generation: Number(row.taskGeneration || 1) })).toString("base64");
  const delaySeconds = Math.max(0, Math.ceil((new Date(row.dueAt).getTime() - Date.now()) / 1000));

  const client = await auth.getClient();
  const accessTokenResult = await client.getAccessToken();
  const accessToken = typeof accessTokenResult === "string" ? accessTokenResult : accessTokenResult.token;
  if (!accessToken) throw new Error("Cloud Tasks access token unavailable");

  const response = await fetch(`https://cloudtasks.googleapis.com/v2/${parent}/tasks`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      task: {
        name: taskPath,
        scheduleTime: { seconds: Math.floor(Date.now() / 1000) + delaySeconds },
        httpRequest: {
          httpMethod: "POST",
          url: `${config.serviceUrl}/internal/alerts/dispatch`,
          headers: { "Content-Type": "application/json" },
          body: payload,
          oidcToken: { serviceAccountEmail: config.serviceAccount, audience: config.audience },
        },
      },
    }),
  });

  if (!response.ok && response.status !== 409) {
    const body = await response.text().catch(() => "");
    throw new Error(`Cloud Tasks createTask failed (${response.status}): ${body.slice(0, 500)}`);
  }
  await AlertOutbox.updateOne(
    { _id: row._id, status: "PENDING", taskGeneration: row.taskGeneration },
    { $set: { taskName: taskPath, taskEnqueuedAt: new Date() } },
  );
  return true;
};

export const enqueueOrderAlertEvents = async (orderId: string): Promise<void> => {
  const rows = await AlertOutbox.find({ orderId, status: "PENDING" }).select("_id").lean();
  await Promise.all(rows.map((row) => enqueueAlertTask(String(row._id)).catch((error) => {
    console.error("[ORDER_ALERT_TASKS] enqueue failed", String(row._id), error instanceof Error ? error.message : "unknown");
  })));
};

export const sweepPendingAlertTasks = async (): Promise<number> => {
  const now = new Date();
  const recoveredLeaseCutoff = new Date(now.getTime() - 2 * 60_000);

  // A task can be lost while the worker process is restarting. Expired leases
  // are returned to PENDING with a new deterministic generation. Device-side
  // event/order dedupe prevents a crash-after-FCM-acceptance retry from
  // producing another audible alert.
  await AlertOutbox.updateMany({
    status: "LEASED",
    leaseUntil: { $lte: recoveredLeaseCutoff },
    attempts: { $gte: MAX_OUTBOX_ATTEMPTS },
  }, {
    $set: { status: "FAILED", leaseId: null, leaseUntil: null, taskName: null, taskEnqueuedAt: null, lastError: "Dispatch lease expired after retry attempts were exhausted" },
    $unset: { resolvedExpireAt: 1 },
  });
  await AlertOutbox.updateMany({
    status: "LEASED",
    leaseUntil: { $lte: recoveredLeaseCutoff },
    attempts: { $lt: MAX_OUTBOX_ATTEMPTS },
  }, {
    $set: { status: "PENDING", leaseId: null, leaseUntil: null, taskName: null, taskEnqueuedAt: null, lastError: "Recovered expired dispatch lease" },
    $unset: { resolvedExpireAt: 1 },
    $inc: { taskGeneration: 1 },
  });

  // Apply event TTL even when Cloud Tasks was never created (for example,
  // missing IAM/configuration during an outage). Otherwise a null taskName
  // would remain eligible forever and an old order alert could be sent late.
  const dueRows = await AlertOutbox.find({
    status: "PENDING",
    dueAt: { $lte: now },
  }).select("_id event dueAt taskName taskEnqueuedAt taskGeneration").sort({ dueAt: 1 }).limit(200).lean();
  const staleTaskCutoff = new Date(now.getTime() - 10 * 60_000);
  for (const row of dueRows) {
    const ttl = row.event === "INITIAL" ? 10 * 60_000
      : row.event === "REMINDER_OUTLET" || row.event === "REMINDER_OWNER" ? 5 * 60_000
      : 60 * 60_000;
    const ageMs = now.getTime() - new Date(row.dueAt).getTime();
    if (ageMs > ttl) {
      const isOwnerBackup = row.event === "REMINDER_OWNER";
      await AlertOutbox.updateOne({ _id: row._id, status: "PENDING", taskGeneration: row.taskGeneration }, {
        $set: {
          // A stale owner backup must remain queryable for authenticated
          // owner reconciliation until the related Order becomes terminal.
          // The FCM task is no longer dispatched late; the pending API is the
          // recovery path for this due, still-unaccepted order.
          status: isOwnerBackup ? "FAILED" : "SKIPPED",
          ...(isOwnerBackup ? {} : { resolvedExpireAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000) }),
          lastError: isOwnerBackup
            ? "Owner backup task expired; retained for authoritative owner reconciliation"
            : "Scheduled alert expired before dispatch",
          taskName: null,
          taskEnqueuedAt: null,
          leaseId: null,
          leaseUntil: null,
        },
        ...(isOwnerBackup ? { $unset: { resolvedExpireAt: 1 } } : {}),
      });
      continue;
    }
    if (row.taskEnqueuedAt && new Date(row.taskEnqueuedAt).getTime() <= staleTaskCutoff.getTime()) {
      await AlertOutbox.updateOne({ _id: row._id, status: "PENDING", taskGeneration: row.taskGeneration }, {
        $set: { taskName: null, taskEnqueuedAt: null, lastError: "Re-enqueued stale Cloud Task" },
        $inc: { taskGeneration: 1 },
      });
    }
  }

  const rows = await AlertOutbox.find({
    status: "PENDING",
    dueAt: { $lte: new Date(now.getTime() + 60_000) },
    $or: [
      { taskName: null },
      { taskName: { $exists: false } },
      { taskEnqueuedAt: null },
      { taskEnqueuedAt: { $exists: false } },
      { nextAttemptAt: { $lte: now } },
    ],
  }).sort({ dueAt: 1 }).limit(100).select("_id").lean();
  let enqueued = 0;
  for (const row of rows) {
    if (await enqueueAlertTask(String(row._id))) enqueued += 1;
  }
  return enqueued;
};

export const verifyInternalTaskOidc = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const config = getTaskConfig();
    if (!config) {
      res.status(503).json({ success: false, message: "Internal task authentication is not configured" });
      return;
    }
    const header = req.headers.authorization;
    const match = typeof header === "string" ? header.match(/^Bearer\s+(.+)$/i) : null;
    if (!match?.[1]) {
      res.status(401).json({ success: false, message: "OIDC bearer token required" });
      return;
    }
    const ticket = await verifier.verifyIdToken({ idToken: match[1], audience: config.audience });
    const payload = ticket.getPayload();
    if (!payload || payload.email_verified !== true || payload.email !== config.serviceAccount) {
      res.status(403).json({ success: false, message: "Internal task identity is not authorized" });
      return;
    }
    next();
  } catch {
    res.status(401).json({ success: false, message: "Invalid internal task identity" });
  }
};
