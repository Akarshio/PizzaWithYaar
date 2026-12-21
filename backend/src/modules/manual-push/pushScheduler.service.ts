import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import Customer from "../customers/customer.model.js";
import { Order } from "../orders/order.model.js";
import { CustomerDevice } from "../customers/customerDevice.model.js";
import { PushDailySchedule } from "./pushSchedule.model.js";
import { PushScheduleRun } from "./pushScheduleRun.model.js";
import { ReviewNotificationJob } from "./reviewNotificationJob.model.js";
import { PushDispatchRecipient } from "./pushDispatchRecipient.model.js";
import { resolvePushAudience, resolveScheduleOutletIds } from "./pushAudience.service.js";
import { createDispatchRecipients, processDispatchRecipients } from "./pushDelivery.service.js";
import { ensureReviewNotificationJob, revalidateReviewOrder } from "./reviewNotification.service.js";
import { getKolkataDateParts, getNextKolkataOccurrence, toKolkataLocalDate } from "./pushTime.js";
import { REVIEW_PLAY_STORE_URL } from "./pushUrl.js";

const REVIEW_TITLE = "How was your Pizza With Yaar experience?";
const REVIEW_BODY = "Tell us about your delivery experience and our app. Your feedback matters to us!";
const LEASE_MS = 4 * 60_000;
const MAX_REVIEW_JOBS_PER_RUN = 40;
const MAX_SCHEDULES_PER_RUN = 40;

const isDuplicateKey = (error: unknown): boolean =>
  Boolean(error && typeof error === "object" && "code" in error && Number((error as { code?: unknown }).code) === 11000);

const updateReviewSummary = async (jobId: mongoose.Types.ObjectId) => {
  const [sent, failed, deactivated, uncertain, pending, claimed, sending, targetedDevices] = await Promise.all([
    PushDispatchRecipient.countDocuments({ dispatchType: "review", dispatchId: jobId, status: "sent" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "review", dispatchId: jobId, status: "failed" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "review", dispatchId: jobId, status: "deactivated" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "review", dispatchId: jobId, status: "uncertain" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "review", dispatchId: jobId, status: "pending" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "review", dispatchId: jobId, status: "claimed" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "review", dispatchId: jobId, status: "sending" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "review", dispatchId: jobId }),
  ]);
  const inProgress = pending + claimed + sending;
  const uncertainCount = uncertain;
  let status: "retry" | "sent" | "partial" | "failed" | "uncertain" | "skipped";
  if (inProgress > 0) status = "retry";
  else if (sent > 0 && (failed > 0 || deactivated > 0 || uncertainCount > 0)) status = "partial";
  else if (sent > 0) status = "sent";
  else if (uncertainCount > 0) status = "uncertain";
  else if (targetedDevices === 0) status = "skipped";
  else status = "failed";
  await ReviewNotificationJob.updateOne(
    { _id: jobId },
    {
      $set: {
        status,
        targetedDevices,
        sent,
        failed,
        deactivated,
        uncertain: uncertainCount,
        retryAt: status === "retry" ? new Date(Date.now() + 60_000) : null,
        sentAt: sent > 0 ? new Date() : null,
        completedAt: status === "retry" ? null : new Date(),
        leaseId: null,
        leaseExpiresAt: null,
      },
    },
  );
  return { status, targetedDevices, sent, failed, deactivated, uncertain: uncertainCount, pending: inProgress };
};

const processReviewJob = async (jobId: mongoose.Types.ObjectId) => {
  const leaseId = randomUUID();
  const now = new Date();
  const job = await ReviewNotificationJob.findOneAndUpdate(
    {
      _id: jobId,
      status: { $in: ["pending", "retry"] },
      dueAt: { $lte: now },
      $or: [{ retryAt: null }, { retryAt: { $lte: now } }],
    },
    {
      $set: { status: "processing", leaseId, leaseExpiresAt: new Date(Date.now() + LEASE_MS), startedAt: now, error: null },
      $inc: { attemptCount: 1 },
    },
    { new: true },
  );
  if (!job) return { claimed: false };

  try {
    const eligibility = await revalidateReviewOrder(job);
    if (!eligibility.eligible) {
      await ReviewNotificationJob.updateOne(
        { _id: job._id, leaseId },
        { $set: { status: "skipped", error: eligibility.reason, completedAt: new Date(), leaseId: null, leaseExpiresAt: null } },
      );
      return { claimed: true, status: "skipped" };
    }

    const activeCustomer = await Customer.exists({ _id: job.customerId, active: true });
    if (!activeCustomer) {
      await ReviewNotificationJob.updateOne(
        { _id: job._id, leaseId },
        { $set: { status: "skipped", error: "Customer is no longer active", completedAt: new Date(), leaseId: null, leaseExpiresAt: null } },
      );
      return { claimed: true, status: "skipped" };
    }

    const existingRecipients = await PushDispatchRecipient.countDocuments({ dispatchType: "review", dispatchId: job._id });
    if (existingRecipients === 0) {
      const devices = await CustomerDevice.find({ customerId: job.customerId, active: true })
        .select({ _id: 1, customerId: 1, token: 1 })
        .lean();
      const tokenSeen = new Set<string>();
      const eligibleDevices = devices.filter((device) => {
        const token = String(device.token ?? "").trim();
        if (!token || tokenSeen.has(token)) return false;
        tokenSeen.add(token);
        return true;
      }).map((device) => ({
        _id: device._id as mongoose.Types.ObjectId,
        customerId: device.customerId as mongoose.Types.ObjectId,
        token: String(device.token).trim(),
      }));
      if (eligibleDevices.length === 0) {
        await ReviewNotificationJob.updateOne(
          { _id: job._id, leaseId },
          { $set: { status: "skipped", error: "Customer has no active registered FCM device", targetedDevices: 0, completedAt: new Date(), leaseId: null, leaseExpiresAt: null } },
        );
        return { claimed: true, status: "skipped" };
      }
      await createDispatchRecipients("review", job._id, eligibleDevices);
    }

    const delivery = await processDispatchRecipients("review", job._id, {
      title: REVIEW_TITLE,
      body: REVIEW_BODY,
      redirectUrl: REVIEW_PLAY_STORE_URL,
      type: "REVIEW_REMINDER",
    });
    const summary = await updateReviewSummary(job._id);
    console.log("[PUSH_SCHEDULER] review job processed", String(job._id), delivery, summary.status);
    return { claimed: true, ...summary };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Review job processing failed";
    await ReviewNotificationJob.updateOne(
      { _id: job._id, leaseId },
      { $set: { status: "retry", retryAt: new Date(Date.now() + 60_000), error: message, leaseId: null, leaseExpiresAt: null } },
    );
    console.error("[PUSH_SCHEDULER] review job failed", String(job._id), error);
    return { claimed: true, status: "retry" };
  }
};

const updateScheduleRunSummary = async (runId: mongoose.Types.ObjectId) => {
  const [sent, failed, deactivated, uncertain, pending, claimed, sending, targetedDevices] = await Promise.all([
    PushDispatchRecipient.countDocuments({ dispatchType: "schedule", dispatchId: runId, status: "sent" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "schedule", dispatchId: runId, status: "failed" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "schedule", dispatchId: runId, status: "deactivated" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "schedule", dispatchId: runId, status: "uncertain" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "schedule", dispatchId: runId, status: "pending" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "schedule", dispatchId: runId, status: "claimed" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "schedule", dispatchId: runId, status: "sending" }),
    PushDispatchRecipient.countDocuments({ dispatchType: "schedule", dispatchId: runId }),
  ]);
  const inProgress = pending + claimed + sending;
  let status: "retry" | "sent" | "partial" | "failed" | "uncertain" | "skipped";
  if (inProgress > 0) status = "retry";
  else if (sent > 0 && (failed > 0 || deactivated > 0 || uncertain > 0)) status = "partial";
  else if (sent > 0) status = "sent";
  else if (uncertain > 0) status = "uncertain";
  else if (targetedDevices === 0) status = "skipped";
  else status = "failed";
  await PushScheduleRun.updateOne(
    { _id: runId },
    {
      $set: {
        status,
        targetedDevices,
        uniqueTokens: targetedDevices,
        sent,
        failed,
        deactivated,
        uncertain,
        retryAt: status === "retry" ? new Date(Date.now() + 60_000) : null,
        completedAt: status === "retry" ? null : new Date(),
        leaseId: null,
        leaseExpiresAt: null,
      },
    },
  );
  return { status, targetedDevices, sent, failed, deactivated, uncertain, pending: inProgress };
};

const advanceSchedule = async (scheduleId: mongoose.Types.ObjectId, scheduledAt: Date) => {
  const schedule = await PushDailySchedule.findById(scheduleId).select({ enabled: 1, sendTime: 1, nextRunAt: 1 }).lean();
  if (!schedule?.enabled || !schedule.nextRunAt || new Date(schedule.nextRunAt).getTime() !== scheduledAt.getTime()) return;
  await PushDailySchedule.updateOne(
    { _id: scheduleId, enabled: true, nextRunAt: scheduledAt },
    { $set: { nextRunAt: getNextKolkataOccurrence(schedule.sendTime, new Date()) } },
  );
};

const processScheduleRun = async (runId: mongoose.Types.ObjectId) => {
  const leaseId = randomUUID();
  const now = new Date();
  const run = await PushScheduleRun.findOneAndUpdate(
    {
      _id: runId,
      status: { $in: ["pending", "retry"] },
      scheduledAt: { $lte: now },
      $or: [{ retryAt: null }, { retryAt: { $lte: now } }],
    },
    {
      $set: { status: "processing", leaseId, leaseExpiresAt: new Date(Date.now() + LEASE_MS), startedAt: now, error: null },
      $inc: { attemptCount: 1 },
    },
    { new: true },
  );
  if (!run) return { claimed: false };

  try {
    const schedule = await PushDailySchedule.findById(run.scheduleId).lean();
    if (
      !schedule || !schedule.enabled || !schedule.nextRunAt ||
      new Date(schedule.nextRunAt).getTime() !== new Date(run.scheduledAt).getTime()
    ) {
      await PushScheduleRun.updateOne(
        { _id: run._id, leaseId },
        { $set: { status: "skipped", error: "Schedule was disabled, deleted or edited before dispatch", completedAt: new Date(), leaseId: null, leaseExpiresAt: null } },
      );
      if (schedule) await advanceSchedule(schedule._id, new Date(run.scheduledAt));
      return { claimed: true, status: "skipped" };
    }

    const existingRecipients = await PushDispatchRecipient.countDocuments({ dispatchType: "schedule", dispatchId: run._id });
    if (existingRecipients === 0) {
      const outletIds = await resolveScheduleOutletIds({ targetScope: run.targetScope, outletId: run.outletId });
      if (outletIds.length === 0) {
        await PushScheduleRun.updateOne(
          { _id: run._id, leaseId },
          { $set: { status: "skipped", error: "No active outlets are eligible for this schedule", completedAt: new Date(), leaseId: null, leaseExpiresAt: null } },
        );
        await advanceSchedule(run.scheduleId, new Date(run.scheduledAt));
        return { claimed: true, status: "skipped" };
      }

      const audience = await resolvePushAudience(outletIds, run.audience);
      await PushScheduleRun.updateOne(
        { _id: run._id, leaseId },
        {
          $set: {
            targetedCustomers: audience.customerIds.length,
            targetedDevices: audience.devices.length,
            uniqueTokens: new Set(audience.devices.map((device) => device.token)).size,
          },
        },
      );
      if (audience.devices.length === 0) {
        await PushScheduleRun.updateOne(
          { _id: run._id, leaseId },
          { $set: { status: "skipped", error: "No eligible customers have an active registered FCM device", completedAt: new Date(), leaseId: null, leaseExpiresAt: null } },
        );
        await advanceSchedule(run.scheduleId, new Date(run.scheduledAt));
        return { claimed: true, status: "skipped" };
      }
      await createDispatchRecipients("schedule", run._id, audience.devices);
    }

    // Re-check the saved schedule immediately before starting FCM dispatch.
    // This prevents a schedule disabled, deleted or edited during audience
    // resolution from sending the stale snapshot it originally claimed.
    const latestSchedule = await PushDailySchedule.findById(run.scheduleId)
      .select({ enabled: 1, nextRunAt: 1 })
      .lean();
    if (
      !latestSchedule ||
      !latestSchedule.enabled ||
      !latestSchedule.nextRunAt ||
      new Date(latestSchedule.nextRunAt).getTime() !== new Date(run.scheduledAt).getTime()
    ) {
      await PushDispatchRecipient.updateMany(
        { dispatchType: "schedule", dispatchId: run._id, status: "pending" },
        { $set: { status: "failed", lastError: "Schedule changed or was disabled before FCM dispatch." } },
      );
      await PushScheduleRun.updateOne(
        { _id: run._id, leaseId },
        { $set: { status: "skipped", error: "Schedule changed or was disabled before FCM dispatch.", completedAt: new Date(), leaseId: null, leaseExpiresAt: null } },
      );
      return { claimed: true, status: "skipped" };
    }

    const delivery = await processDispatchRecipients("schedule", run._id, {
      title: run.title,
      body: run.message,
      imageUrl: run.imageUrl,
      redirectUrl: run.redirectUrl,
      type: "CUSTOM_PUSH",
      scheduleId: String(run.scheduleId),
    });
    const summary = await updateScheduleRunSummary(run._id);
    if (summary.status !== "retry") await advanceSchedule(run.scheduleId, new Date(run.scheduledAt));
    console.log("[PUSH_SCHEDULER] daily schedule processed", String(run.scheduleId), String(run._id), delivery, summary.status);
    return { claimed: true, ...summary };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Schedule execution failed";
    await PushScheduleRun.updateOne(
      { _id: run._id, leaseId },
      { $set: { status: "retry", retryAt: new Date(Date.now() + 60_000), error: message, leaseId: null, leaseExpiresAt: null } },
    );
    console.error("[PUSH_SCHEDULER] schedule run failed", String(run._id), error);
    return { claimed: true, status: "retry" };
  }
};

const ensureDueScheduleRun = async (schedule: any) => {
  const scheduledAt = new Date(schedule.nextRunAt);
  const localDate = toKolkataLocalDate(scheduledAt);
  try {
    return await PushScheduleRun.findOneAndUpdate(
      { scheduleId: schedule._id, localDate },
      {
        $setOnInsert: {
          scheduleId: schedule._id,
          localDate,
          scheduledAt,
          status: "pending",
          targetScope: schedule.targetScope,
          outletId: schedule.outletId ?? null,
          audience: schedule.audience,
          title: schedule.title,
          message: schedule.message,
          imageUrl: schedule.imageUrl ?? null,
          redirectUrl: schedule.redirectUrl ?? null,
          attemptCount: 0,
          targetedCustomers: 0,
          targetedDevices: 0,
          uniqueTokens: 0,
          sent: 0,
          failed: 0,
          deactivated: 0,
          uncertain: 0,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    return PushScheduleRun.findOne({ scheduleId: schedule._id, localDate });
  }
};

const isTerminalStatus = (status: string) =>
  ["sent", "partial", "failed", "uncertain", "skipped"].includes(status);


const reconcilePendingReviewOutbox = async () => {
  const pendingOrders = await Order.find({
    reviewNotificationPending: true,
    source: "customer_app",
    orderStatus: "completed",
  })
    .sort({ completedAt: 1, _id: 1 })
    .limit(100)
    .select({ _id: 1 })
    .lean();

  let reconciled = 0;
  for (const order of pendingOrders) {
    try {
      await ensureReviewNotificationJob(order._id);
      reconciled += 1;
    } catch (error) {
      console.error("[PUSH_SCHEDULER] review outbox reconciliation failed", String(order._id), error);
    }
  }
  return reconciled;
};

export const runPushScheduler = async () => {
  const now = new Date();
  let reviewProcessed = 0;
  let schedulesProcessed = 0;

  // Recover orders whose completion was saved but whose process stopped before
  // it could insert the review job. The order-level marker and unique job index
  // make this reconciliation safe across restarts and concurrent instances.
  const reviewOutboxReconciled = await reconcilePendingReviewOutbox();

  // Recover expired top-level leases. Recipient-level `sending` entries are
  // converted to uncertain by processDispatchRecipients and are never resent.
  await ReviewNotificationJob.updateMany(
    { status: "processing", leaseExpiresAt: { $lte: now } },
    { $set: { status: "retry", retryAt: now, leaseId: null, leaseExpiresAt: null, error: "Recovered expired worker lease" } },
  );
  await PushScheduleRun.updateMany(
    { status: "processing", leaseExpiresAt: { $lte: now } },
    { $set: { status: "retry", retryAt: now, leaseId: null, leaseExpiresAt: null, error: "Recovered expired worker lease" } },
  );

  for (let index = 0; index < MAX_REVIEW_JOBS_PER_RUN; index += 1) {
    const candidate = await ReviewNotificationJob.findOne({
      status: { $in: ["pending", "retry"] },
      dueAt: { $lte: now },
      $or: [{ retryAt: null }, { retryAt: { $lte: now } }],
    }).sort({ dueAt: 1, createdAt: 1 }).select({ _id: 1 }).lean();
    if (!candidate) break;
    const result = await processReviewJob(candidate._id as mongoose.Types.ObjectId);
    if (!result.claimed) break;
    reviewProcessed += 1;
  }

  const dueSchedules = await PushDailySchedule.find({ enabled: true, nextRunAt: { $lte: now } })
    .sort({ nextRunAt: 1, _id: 1 })
    .limit(MAX_SCHEDULES_PER_RUN)
    .lean();

  for (const schedule of dueSchedules) {
    const scheduledAt = new Date(schedule.nextRunAt);
    const localDate = toKolkataLocalDate(scheduledAt);
    const nowParts = getKolkataDateParts(now);
    const sameLocalDate = localDate === nowParts.date;
    const run = await ensureDueScheduleRun(schedule);
    if (!run) continue;

    if (isTerminalStatus(run.status)) {
      await advanceSchedule(schedule._id, scheduledAt);
      continue;
    }

    if (!sameLocalDate) {
      await PushScheduleRun.updateOne(
        { _id: run._id, status: { $in: ["pending", "retry"] } },
        { $set: { status: "skipped", error: "Missed daily schedule execution window", completedAt: now } },
      );
      await advanceSchedule(schedule._id, scheduledAt);
      schedulesProcessed += 1;
      continue;
    }

    const result = await processScheduleRun(run._id as mongoose.Types.ObjectId);
    if (result.claimed) schedulesProcessed += 1;
  }

  return {
    success: true,
    timezone: "Asia/Kolkata",
    reviewJobsProcessed: reviewProcessed,
    reviewOutboxReconciled,
    dailySchedulesProcessed: schedulesProcessed,
    checkedAt: now.toISOString(),
  };
};
