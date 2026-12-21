import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { getFirebaseMessaging } from "../../config/firebaseAdmin.js";
import { CustomerDevice } from "../customers/customerDevice.model.js";
import { PushDispatchRecipient, type PushDispatchType } from "./pushDispatchRecipient.model.js";

export interface PushMessageInput {
  title: string;
  body: string;
  imageUrl?: string | null;
  redirectUrl?: string | null;
  type: "CUSTOM_PUSH" | "REVIEW_REMINDER";
  scheduleId?: string;
}

export interface PushDeliveryCounts {
  targeted: number;
  sent: number;
  failed: number;
  deactivated: number;
  uncertain: number;
}

const INVALID_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

const RETRYABLE_FCM_CODES = new Set([
  "messaging/internal-error",
  "messaging/server-unavailable",
  "messaging/unavailable",
  "messaging/unknown-error",
  "messaging/message-rate-exceeded",
  "messaging/device-message-rate-exceeded",
  "messaging/topics-message-rate-exceeded",
]);

const toBatches = <T>(values: T[], size: number): T[][] => {
  const output: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    output.push(values.slice(index, index + size));
  }
  return output;
};

const buildFirebaseMessage = (tokens: string[], input: PushMessageInput) => ({
  tokens,
  notification: {
    title: input.title,
    body: input.body,
    ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
  },
  android: {
    priority: "high" as const,
    notification: {
      ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
    },
  },
  data: {
    type: input.type,
    ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
    ...(input.redirectUrl ? { redirectUrl: input.redirectUrl } : {}),
    ...(input.scheduleId ? { scheduleId: input.scheduleId } : {}),
  },
});

export const sendImmediatePushToDevices = async (
  devices: Array<{ _id: mongoose.Types.ObjectId; token: string }>,
  input: PushMessageInput,
): Promise<PushDeliveryCounts> => {
  const uniqueByToken = new Map<string, mongoose.Types.ObjectId>();
  for (const device of devices) {
    const token = String(device.token ?? "").trim();
    if (token && !uniqueByToken.has(token)) uniqueByToken.set(token, device._id);
  }
  const uniqueTokens = [...uniqueByToken.keys()];
  const invalidTokens: string[] = [];
  let sent = 0;
  let failed = 0;

  if (uniqueTokens.length === 0) {
    return { targeted: 0, sent: 0, failed: 0, deactivated: 0, uncertain: 0 };
  }

  const messaging = getFirebaseMessaging();
  for (const tokenBatch of toBatches(uniqueTokens, 500)) {
    const response = await messaging.sendEachForMulticast(buildFirebaseMessage(tokenBatch, input));
    sent += response.successCount;
    failed += response.failureCount;
    response.responses.forEach((item, index) => {
      if (item.error && INVALID_TOKEN_CODES.has(item.error.code)) {
        invalidTokens.push(tokenBatch[index]);
      }
    });
  }

  let deactivated = 0;
  if (invalidTokens.length > 0) {
    const result = await CustomerDevice.updateMany(
      { token: { $in: invalidTokens } },
      { $set: { active: false, lastSeenAt: new Date() } },
    );
    deactivated = result.modifiedCount;
  }

  return {
    targeted: uniqueTokens.length,
    sent,
    failed,
    deactivated,
    uncertain: 0,
  };
};

export const createDispatchRecipients = async (
  dispatchType: PushDispatchType,
  dispatchId: mongoose.Types.ObjectId,
  devices: Array<{ _id: mongoose.Types.ObjectId; customerId: mongoose.Types.ObjectId; token: string }>,
): Promise<void> => {
  if (devices.length === 0) return;
  const operations = devices.map((device) => ({
    updateOne: {
      filter: { dispatchType, dispatchId, deviceId: device._id },
      update: {
        $setOnInsert: {
          dispatchType,
          dispatchId,
          deviceId: device._id,
          customerId: device.customerId,
          status: "pending",
          attemptCount: 0,
          nextAttemptAt: new Date(),
        },
      },
      upsert: true,
    },
  }));
  for (const batch of toBatches(operations, 1000)) {
    await PushDispatchRecipient.bulkWrite(batch, { ordered: false });
  }
};

export const processDispatchRecipients = async (
  dispatchType: PushDispatchType,
  dispatchId: mongoose.Types.ObjectId,
  input: PushMessageInput,
  maxRecipients = 5000,
): Promise<PushDeliveryCounts & { pending: number; total: number }> => {
  const now = new Date();
  // A process that died before an FCM call is safe to release. Once a send was
  // marked `sending`, its acceptance may be unknown and it is never blindly resent.
  await PushDispatchRecipient.updateMany(
    { dispatchType, dispatchId, status: "claimed", leaseExpiresAt: { $lte: now } },
    { $set: { status: "pending", claimId: null, leaseExpiresAt: null } },
  );
  await PushDispatchRecipient.updateMany(
    { dispatchType, dispatchId, status: "sending", leaseExpiresAt: { $lte: now } },
    { $set: { status: "uncertain", claimId: null, leaseExpiresAt: null, lastError: "Worker lease expired during FCM request; not resent to prevent duplicates." } },
  );

  const messaging = getFirebaseMessaging();
  let processed = 0;
  while (processed < maxRecipients) {
    const pending = await PushDispatchRecipient.find({
      dispatchType,
      dispatchId,
      status: "pending",
      nextAttemptAt: { $lte: new Date() },
    })
      .sort({ createdAt: 1, _id: 1 })
      .limit(Math.min(500, maxRecipients - processed))
      .select({ _id: 1 })
      .lean();

    if (pending.length === 0) break;
    const candidateIds = pending.map((item) => item._id);
    const claimId = randomUUID();
    const leaseExpiresAt = new Date(Date.now() + 4 * 60_000);
    await PushDispatchRecipient.updateMany(
      { _id: { $in: candidateIds }, status: "pending" },
      {
        $set: { status: "claimed", claimId, leaseExpiresAt },
        $inc: { attemptCount: 1 },
      },
    );
    const claimed = await PushDispatchRecipient.find({
      _id: { $in: candidateIds },
      status: "claimed",
      claimId,
    }).lean();
    if (claimed.length === 0) continue;

    const deviceIds = claimed.map((item) => item.deviceId);
    const currentDevices = await CustomerDevice.find({
      _id: { $in: deviceIds },
      active: true,
    })
      .select({ _id: 1, token: 1 })
      .lean();
    const deviceById = new Map(currentDevices.map((device) => [String(device._id), device]));
    const invalidDeviceIds: mongoose.Types.ObjectId[] = [];
    const tokenRows: Array<{ recipientId: mongoose.Types.ObjectId; token: string; attemptCount: number }> = [];

    for (const recipient of claimed) {
      const device = deviceById.get(String(recipient.deviceId));
      const token = String(device?.token ?? "").trim();
      if (!device || !token) {
        invalidDeviceIds.push(recipient._id as mongoose.Types.ObjectId);
      } else {
        tokenRows.push({
          recipientId: recipient._id as mongoose.Types.ObjectId,
          token,
          attemptCount: recipient.attemptCount,
        });
      }
    }

    if (invalidDeviceIds.length > 0) {
      await PushDispatchRecipient.updateMany(
        { _id: { $in: invalidDeviceIds }, status: "claimed", claimId },
        { $set: { status: "deactivated", claimId: null, leaseExpiresAt: null, lastError: "Device is no longer active or has no FCM token." } },
      );
    }

    const currentTokens = new Set<string>();
    const dedupedRows = tokenRows.filter((row) => {
      if (currentTokens.has(row.token)) return false;
      currentTokens.add(row.token);
      return true;
    });

    if (dedupedRows.length > 0) {
      const activeIds = dedupedRows.map((row) => row.recipientId);
      await PushDispatchRecipient.updateMany(
        { _id: { $in: activeIds }, status: "claimed", claimId },
        { $set: { status: "sending", leaseExpiresAt: new Date(Date.now() + 4 * 60_000) } },
      );

      try {
        const response = await messaging.sendEachForMulticast(
          buildFirebaseMessage(dedupedRows.map((row) => row.token), input),
        );
        const writes = response.responses.map((item, index) => {
          const row = dedupedRows[index];
          if (item.success) {
            return {
              updateOne: {
                filter: { _id: row.recipientId, status: "sending", claimId },
                update: { $set: { status: "sent", sentAt: new Date(), claimId: null, leaseExpiresAt: null, lastError: null } },
              },
            };
          }

          const code = String(item.error?.code ?? "messaging/unknown-error");
          if (INVALID_TOKEN_CODES.has(code)) {
            return {
              updateOne: {
                filter: { _id: row.recipientId, status: "sending", claimId },
                update: { $set: { status: "deactivated", claimId: null, leaseExpiresAt: null, lastError: code } },
              },
            };
          }

          if (RETRYABLE_FCM_CODES.has(code) && row.attemptCount < 5) {
            return {
              updateOne: {
                filter: { _id: row.recipientId, status: "sending", claimId },
                update: {
                  $set: {
                    status: "pending",
                    claimId: null,
                    leaseExpiresAt: null,
                    nextAttemptAt: new Date(Date.now() + Math.min(15, row.attemptCount) * 60_000),
                    lastError: code,
                  },
                },
              },
            };
          }

          return {
            updateOne: {
              filter: { _id: row.recipientId, status: "sending", claimId },
              update: { $set: { status: "failed", claimId: null, leaseExpiresAt: null, lastError: code } },
            },
          };
        });
        if (writes.length > 0) {
          await PushDispatchRecipient.bulkWrite(writes, { ordered: false });
        }

        const invalidIndexes = response.responses
          .map((item, index) => item.error && INVALID_TOKEN_CODES.has(item.error.code) ? index : -1)
          .filter((index) => index >= 0);
        if (invalidIndexes.length > 0) {
          const invalidTokens = invalidIndexes.map((index) => dedupedRows[index].token);
          await CustomerDevice.updateMany(
            { token: { $in: invalidTokens } },
            { $set: { active: false, lastSeenAt: new Date() } },
          );
        }
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 500) : "Unknown FCM transport error";
        await PushDispatchRecipient.updateMany(
          { _id: { $in: activeIds }, status: "sending", claimId },
          { $set: { status: "uncertain", claimId: null, leaseExpiresAt: null, lastError: message } },
        );
      }
    }

    processed += claimed.length;
  }

  const [sent, failed, deactivated, uncertain, pending, claimed, sending, total] = await Promise.all([
    PushDispatchRecipient.countDocuments({ dispatchType, dispatchId, status: "sent" }),
    PushDispatchRecipient.countDocuments({ dispatchType, dispatchId, status: "failed" }),
    PushDispatchRecipient.countDocuments({ dispatchType, dispatchId, status: "deactivated" }),
    PushDispatchRecipient.countDocuments({ dispatchType, dispatchId, status: "uncertain" }),
    PushDispatchRecipient.countDocuments({ dispatchType, dispatchId, status: "pending" }),
    PushDispatchRecipient.countDocuments({ dispatchType, dispatchId, status: "claimed" }),
    PushDispatchRecipient.countDocuments({ dispatchType, dispatchId, status: "sending" }),
    PushDispatchRecipient.countDocuments({ dispatchType, dispatchId }),
  ]);

  return {
    targeted: total,
    total,
    sent,
    failed,
    deactivated,
    uncertain,
    pending: pending + claimed + sending,
  };
};
