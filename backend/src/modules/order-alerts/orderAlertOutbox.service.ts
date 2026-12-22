import crypto from "node:crypto";
import { Types, type ClientSession } from "mongoose";
import { getFirebaseMessaging } from "../../config/firebaseAdmin.js";
import { Order, type IOrder } from "../orders/order.model.js";
import { AdminUser } from "../admin/adminUser.model.js";
import { Outlet } from "../outlets/outlet.model.js";
import { RestaurantDevice } from "../devices/device.model.js";
import { AlertOutbox, type AlertOutboxEvent, type IAlertOutbox } from "./alertOutbox.model.js";
import { enqueueAlertTask, enqueueOrderAlertEvents } from "./cloudTasks.service.js";

const OUTBOX_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;
const LEASE_MS = 90_000;
const MAX_ATTEMPTS = 8;
const FCM_BATCH_SIZE = 500;
const ALERT_CHANNEL_ID = "pwy_order_alert_v3";

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
const emptyAcceptedBy = (value: unknown) => value == null || String(value).trim() === "";

const isEligibleCustomerAppOrder = (order: IOrder | any): boolean => {
  if (order.source !== "customer_app" || !order.customerId || !order.outletId) return false;
  const paidUpi = order.paymentMethod === "upi" && order.paymentStatus === "paid" && order.orderStatus === "confirmed";
  const eligibleCod = order.paymentMethod === "cash" && order.paymentStatus === "pending" && order.orderStatus === "pending";
  return paidUpi || eligibleCod;
};

const makeOutboxRecord = (
  order: IOrder | any,
  event: AlertOutboxEvent,
  dueAt: Date,
  version: number,
) => ({
  orderId: order._id,
  outletId: order.outletId,
  event,
  version,
  dueAt,
  status: "PENDING" as const,
  attempts: 0,
  taskGeneration: 1,
  deviceResults: [],
});

export const createNewOrderAlertOutboxInSession = async (
  order: IOrder | any,
  session: ClientSession,
): Promise<void> => {
  if (!isEligibleCustomerAppOrder(order)) return;
  const now = new Date();
  await AlertOutbox.create([
    makeOutboxRecord(order, "INITIAL", now, 1),
    makeOutboxRecord(order, "REMINDER_OUTLET", new Date(now.getTime() + 60_000), 1),
    makeOutboxRecord(order, "REMINDER_OWNER", new Date(now.getTime() + 60_000), 1),
  ], {
    session,
    // Mongoose 9 requires ordered:true when create() receives multiple
    // documents together with a transaction session. Keeping this awaited
    // inside the caller's transaction ensures any insert failure aborts the
    // enclosing Order/Payment/AlertOutbox transaction.
    ordered: true,
  });
};

export const enqueueNewOrderAlertOutbox = async (orderId: string): Promise<void> => {
  await enqueueOrderAlertEvents(orderId);
};

export const markPendingOrderRemindersSkippedInSession = async (
  orderId: Types.ObjectId,
  session: ClientSession,
): Promise<void> => {
  const resolvedExpireAt = new Date(Date.now() + OUTBOX_RETENTION_MS);

  // Unsent reminders become resolved/skipped as part of the same terminal
  // order transaction. This revokes an active owner-backup lease as well.
  await AlertOutbox.updateMany({
    orderId,
    event: { $in: ["INITIAL", "REMINDER_OUTLET", "REMINDER_OWNER"] },
    status: { $in: ["PENDING", "LEASED"] },
  }, {
    $set: {
      status: "SKIPPED",
      leaseId: null,
      leaseUntil: null,
      resolvedExpireAt,
      lastError: "Order became terminal before reminder dispatch",
    },
  }, { session });

  // Owner backup rows are the durable source for owner reconciliation. They
  // must remain unexpired while the order is unaccepted, even after SENT or
  // PARTIAL FCM acceptance. Only this committed terminal transition starts
  // their 14-day retention window.
  await AlertOutbox.updateMany({
    orderId,
    event: "REMINDER_OWNER",
    status: { $in: ["SENT", "PARTIAL", "FAILED", "SKIPPED"] },
  }, {
    $set: { resolvedExpireAt },
    $unset: { leaseId: 1, leaseUntil: 1 },
  }, { session });
};

export const createTerminalAlertOutboxInSession = async (
  order: IOrder | any,
  event: "ACCEPTED" | "CANCELLED",
  session: ClientSession,
): Promise<void> => {
  if (order.source !== "customer_app" || !order.outletId) return;
  await markPendingOrderRemindersSkippedInSession(order._id, session);
  await AlertOutbox.updateOne(
    { orderId: order._id, event },
    { $setOnInsert: makeOutboxRecord(order, event, new Date(), 2) },
    { upsert: true, session },
  );
};

export const enqueueTerminalAlertOutbox = async (orderId: string): Promise<void> => {
  await enqueueOrderAlertEvents(orderId);
};

interface TargetDevice {
  _id: Types.ObjectId;
  token: string;
  alertProtocolVersion?: number;
}

const getManagerDevices = async (outletId: Types.ObjectId): Promise<TargetDevice[]> => {
  const activeManagers = await AdminUser.find({ role: "manager", active: true, outletId })
    .select("_id").lean();
  const managerIds = activeManagers.map((admin) => admin._id);
  const devices = await RestaurantDevice.find({
    active: true,
    outletId,
    token: { $exists: true, $ne: "" },
    role: "manager",
    adminId: { $in: managerIds },
  }).select("_id token alertProtocolVersion").lean();
  return devices as unknown as TargetDevice[];
};

const getActiveOwnerDevices = async (): Promise<TargetDevice[]> => {
  const owners = await AdminUser.find({ role: "owner", active: true }).select("_id").lean();
  if (!owners.length) return [];
  const devices = await RestaurantDevice.find({
    active: true,
    role: "owner",
    adminId: { $in: owners.map((owner) => owner._id) },
    token: { $exists: true, $ne: "" },
  }).select("_id token alertProtocolVersion").lean();
  return devices as unknown as TargetDevice[];
};

const getOwnerDevicesWithBackup = async (orderId: Types.ObjectId): Promise<TargetDevice[]> => {
  // targetDeviceIds is committed before the FCM call begins. It covers the
  // window where REMINDER_OWNER is still LEASED and its per-device outcomes
  // have not yet been written, so a racing terminal event still reaches every
  // owner device that may receive the in-flight backup.
  const backup = await AlertOutbox.findOne({ orderId, event: "REMINDER_OWNER" })
    .select("targetDeviceIds deviceResults").lean();
  const ids = new Set<string>(
    (backup?.targetDeviceIds ?? []).map((id: any) => String(id)),
  );
  for (const item of backup?.deviceResults ?? []) {
    if (item.status === "ACCEPTED_BY_FCM" || item.status === "RETRYABLE_FAILURE") {
      ids.add(String(item.deviceId));
    }
  }
  if (!ids.size) return [];
  return await RestaurantDevice.find({
    _id: { $in: Array.from(ids).map((id) => new Types.ObjectId(id)) },
    active: true,
    role: "owner",
    token: { $exists: true, $ne: "" },
  }).select("_id token alertProtocolVersion").lean() as unknown as TargetDevice[];
};

const resolveDevices = async (row: IAlertOutbox): Promise<TargetDevice[]> => {
  if (row.event === "REMINDER_OWNER") return getActiveOwnerDevices();
  if (row.event === "ACCEPTED" || row.event === "CANCELLED") {
    const [managers, owners] = await Promise.all([
      getManagerDevices(row.outletId),
      getOwnerDevicesWithBackup(row.orderId),
    ]);
    return [...new Map([...managers, ...owners].map((device) => [String(device._id), device])).values()];
  }
  return getManagerDevices(row.outletId);
};

const claimOutbox = async (id: string, generation: number) => {
  const now = new Date();
  const leaseId = crypto.randomUUID();
  return AlertOutbox.findOneAndUpdate({
    _id: id,
    taskGeneration: generation,
    dueAt: { $lte: now },
    $or: [
      { status: "PENDING" },
      { status: "LEASED", leaseUntil: { $lte: now } },
    ],
  }, {
    $set: { status: "LEASED", leaseId, leaseUntil: new Date(now.getTime() + LEASE_MS) },
    $inc: { attempts: 1 },
  }, { new: true });
};

const orderStillEligible = async (row: IAlertOutbox) => {
  const order = await Order.findById(row.orderId)
    .select("_id orderId outletId source customerId paymentMethod paymentStatus orderStatus acceptedBy acceptedAt total")
    .lean();
  if (!order) return { order: null, eligible: false };
  // Terminal events must still be delivered so devices can stop an existing
  // alert even if an outlet was subsequently deactivated. New/reminder alerts
  // are sent only while the original outlet remains active.
  if (row.event === "ACCEPTED") {
    // Acceptance is a committed fact recorded by acceptedBy + acceptedAt.
    // The order may already have advanced to ready, delivery, or completed
    // before this stop-event task is dispatched.
    const acceptedAt = order.acceptedAt ? new Date(order.acceptedAt) : null;
    const committedAcceptance = !emptyAcceptedBy(order.acceptedBy)
      && Boolean(acceptedAt && Number.isFinite(acceptedAt.getTime()));
    return { order, eligible: committedAcceptance };
  }
  if (row.event === "CANCELLED") return { order, eligible: order.orderStatus === "cancelled" };
  const activeOutlet = await Outlet.findOne({ _id: order.outletId, active: true }).select("_id").lean();
  return { order, eligible: Boolean(activeOutlet) && isEligibleCustomerAppOrder(order) && emptyAcceptedBy(order.acceptedBy) };
};

const recordDeviceResult = async (
  rowId: Types.ObjectId,
  leaseId: string | null | undefined,
  device: TargetDevice,
  tokenHash: string,
  result: { status: "ACCEPTED_BY_FCM" | "INVALID" | "RETRYABLE_FAILURE"; messageId?: string; lastError?: string },
) => {
  if (!leaseId) return;
  const setFields: Record<string, unknown> = {
    "deviceResults.$.deviceId": device._id,
    "deviceResults.$.status": result.status,
    "deviceResults.$.updatedAt": new Date(),
    "deviceResults.$.lastError": result.lastError?.slice(0, 300) ?? undefined,
    "deviceResults.$.messageId": result.messageId,
  };
  const updated = await AlertOutbox.updateOne(
    { _id: rowId, leaseId, "deviceResults.tokenHash": tokenHash },
    { $set: setFields, $inc: { "deviceResults.$.attempts": 1 } },
  );
  if (updated.matchedCount === 0) {
    await AlertOutbox.updateOne({ _id: rowId, leaseId, "deviceResults.tokenHash": { $ne: tokenHash } }, { $push: { deviceResults: {
      deviceId: device._id,
      tokenHash,
      status: result.status,
      attempts: 1,
      ...(result.messageId ? { messageId: result.messageId } : {}),
      ...(result.lastError ? { lastError: result.lastError.slice(0, 300) } : {}),
      updatedAt: new Date(),
    } } });
  }
};

const buildData = (row: IAlertOutbox, order: any) => {
  const type = row.event === "ACCEPTED" ? "ORDER_ACCEPTED" : row.event === "CANCELLED" ? "ORDER_CANCELLED" : "NEW_ORDER";
  return {
    type,
    event: row.event,
    eventId: `${String(row._id)}:${row.version}`,
    version: String(row.version),
    orderId: String(order.orderId),
    outletId: String(order.outletId),
    total: String(Number(order.total ?? 0)),
    paymentMethod: String(order.paymentMethod ?? "pending"),
    paymentStatus: String(order.paymentStatus ?? "pending"),
    source: String(order.source ?? "customer_app"),
    timestamp: String(Date.now()),
  };
};

const isInvalidTokenError = (code?: string) =>
  code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token";

export const dispatchAlertOutbox = async (outboxId: string, generation: number) => {
  const row = await claimOutbox(outboxId, generation);
  if (!row) return { claimed: false };
  try {
    const eligibility = await orderStillEligible(row);
    if (!eligibility.order || !eligibility.eligible) {
      const order = eligibility.order as any;
      const ownerBackupStillUnaccepted = row.event === "REMINDER_OWNER"
        && Boolean(order)
        && order.orderStatus !== "cancelled"
        && emptyAcceptedBy(order.acceptedBy)
        && !order.acceptedAt;
      await AlertOutbox.updateOne({ _id: row._id, leaseId: row.leaseId, status: "LEASED" }, {
        $set: {
          status: ownerBackupStillUnaccepted ? "FAILED" : "SKIPPED",
          leaseId: null,
          leaseUntil: null,
          lastError: "Order no longer eligible",
          ...(ownerBackupStillUnaccepted ? {} : { resolvedExpireAt: new Date(Date.now() + OUTBOX_RETENTION_MS) }),
        },
        ...(ownerBackupStillUnaccepted ? { $unset: { resolvedExpireAt: 1 } } : {}),
      });
      return { claimed: true, skipped: !ownerBackupStillUnaccepted, failed: ownerBackupStillUnaccepted };
    }

    const allDevices = await resolveDevices(row);
    const deduped = [...new Map(allDevices
      .filter((device) => device.token?.trim())
      .map((device) => [sha256(device.token.trim()), device])).values()];
    if (!deduped.length) {
      const isUnresolvedOwnerBackup = row.event === "REMINDER_OWNER";
      await AlertOutbox.updateOne({ _id: row._id, leaseId: row.leaseId, status: "LEASED" }, {
        $set: {
          status: isUnresolvedOwnerBackup ? "FAILED" : "SKIPPED",
          leaseId: null,
          leaseUntil: null,
          lastError: "No active registered recipient devices",
          ...(isUnresolvedOwnerBackup ? {} : { resolvedExpireAt: new Date(Date.now() + OUTBOX_RETENTION_MS) }),
        },
        ...(isUnresolvedOwnerBackup ? { $unset: { resolvedExpireAt: 1 } } : {}),
      });
      return { claimed: true, skipped: !isUnresolvedOwnerBackup, failed: isUnresolvedOwnerBackup };
    }

    if (row.event === "REMINDER_OWNER") {
      const snapshot = await AlertOutbox.updateOne(
        { _id: row._id, leaseId: row.leaseId, status: "LEASED" },
        { $set: { targetDeviceIds: deduped.map((device) => device._id) } },
      );
      if (snapshot.matchedCount === 0) {
        return { claimed: true, skipped: true, leaseLost: true };
      }
      // A terminal event may have committed immediately after the recipient
      // snapshot. Never initiate the backup send if that event revoked the lease.
      const leaseStillActive = await AlertOutbox.exists({ _id: row._id, leaseId: row.leaseId, status: "LEASED" });
      if (!leaseStillActive) return { claimed: true, skipped: true, leaseLost: true };
    }

    const prior = new Set(row.deviceResults
      .filter((result) => result.status === "ACCEPTED_BY_FCM" || result.status === "INVALID")
      .map((result) => result.tokenHash));
    const pendingDevices = deduped.filter((device) => !prior.has(sha256(device.token.trim())));
    if (!pendingDevices.length) {
      const acceptedBefore = row.deviceResults.some((result) => result.status === "ACCEPTED_BY_FCM");
      const invalidBefore = row.deviceResults.some((result) => result.status === "INVALID");
      const finalStatus = acceptedBefore ? (invalidBefore ? "PARTIAL" : "SENT") : "FAILED";
      const ownerBackupRemainsUnresolved = row.event === "REMINDER_OWNER";
      await AlertOutbox.updateOne({ _id: row._id, leaseId: row.leaseId }, {
        $set: {
          status: finalStatus,
          sentAt: acceptedBefore ? new Date() : null,
          leaseId: null,
          leaseUntil: null,
          ...(!ownerBackupRemainsUnresolved && acceptedBefore && !row.deviceResults.some((result) => result.status === "RETRYABLE_FAILURE")
            ? { resolvedExpireAt: new Date(Date.now() + OUTBOX_RETENTION_MS) }
            : {}),
          lastError: finalStatus === "PARTIAL" ? "Some registered device tokens were invalid and deactivated" : finalStatus === "FAILED" ? "No token was accepted by FCM" : null,
        },
        ...(ownerBackupRemainsUnresolved ? { $unset: { resolvedExpireAt: 1 } } : {}),
      });
      return { claimed: true, sent: acceptedBefore, failed: !acceptedBefore, alreadyAccepted: acceptedBefore };
    }

    const data = buildData(row, eligibility.order);
    const notifyUser = row.event === "INITIAL" || row.event === "REMINDER_OUTLET" || row.event === "REMINDER_OWNER";
    const title = row.event === "REMINDER_OWNER" ? "Order Still Waiting" : "New Order";
    const body = `Order #${eligibility.order.orderId} is waiting for confirmation.`;
    const ttlMs = row.event === "INITIAL" ? 10 * 60_000 : row.event === "REMINDER_OUTLET" || row.event === "REMINDER_OWNER" ? 5 * 60_000 : 60 * 60_000;
    const groups = [1, 2].map((protocol) => ({
      protocol,
      devices: pendingDevices.filter((device) => Number(device.alertProtocolVersion ?? 1) === protocol),
    })).filter((group) => group.devices.length > 0);

    const messaging = getFirebaseMessaging();
    let retryableFailure = false;
    for (const group of groups) {
      for (let offset = 0; offset < group.devices.length; offset += FCM_BATCH_SIZE) {
        const chunk = group.devices.slice(offset, offset + FCM_BATCH_SIZE);
        const tokens = chunk.map((device) => device.token.trim());
        try {
          // v1 clients already understand ORDER_ACCEPTED as the alert-stop event.
          // Preserve their behavior for cancellation; v2 clients receive the explicit ORDER_CANCELLED event.
          const protocolData = group.protocol === 1 && row.event === "CANCELLED"
            ? { ...data, type: "ORDER_ACCEPTED" }
            : data;
          const response = await messaging.sendEachForMulticast({
            tokens,
            data: protocolData,
            ...(group.protocol === 1 && notifyUser ? { notification: { title, body } } : {}),
            android: {
              priority: "high",
              ttl: ttlMs,
              ...(group.protocol === 1 && notifyUser ? { notification: { channelId: ALERT_CHANNEL_ID } } : {}),
            },
          });
          for (let index = 0; index < response.responses.length; index += 1) {
            const device = chunk[index];
            const result = response.responses[index];
            if (!device || !result) continue;
            const tokenHash = sha256(device.token.trim());
            if (result.success) {
              await recordDeviceResult(row._id, row.leaseId, device, tokenHash, { status: "ACCEPTED_BY_FCM", messageId: result.messageId });
              continue;
            }
            const code = result.error?.code;
            if (isInvalidTokenError(code)) {
              await RestaurantDevice.updateOne({ _id: device._id, token: device.token }, { $set: { active: false } });
              await recordDeviceResult(row._id, row.leaseId, device, tokenHash, { status: "INVALID", lastError: code });
            } else {
              retryableFailure = true;
              await recordDeviceResult(row._id, row.leaseId, device, tokenHash, { status: "RETRYABLE_FAILURE", lastError: code ?? "FCM_SEND_FAILED" });
            }
          }
        } catch (error) {
          retryableFailure = true;
          const safeMessage = "FCM_BATCH_SEND_FAILED";
          for (const device of chunk) {
            await recordDeviceResult(row._id, row.leaseId, device, sha256(device.token.trim()), { status: "RETRYABLE_FAILURE", lastError: safeMessage });
          }
        }
      }
    }

    const latest = await AlertOutbox.findById(row._id).select("deviceResults").lean();
    const latestResults = latest?.deviceResults ?? [];
    const retryPending = latestResults.some((result: any) => result.status === "RETRYABLE_FAILURE");
    const acceptedCount = latestResults.filter((result: any) => result.status === "ACCEPTED_BY_FCM").length;
    if (retryableFailure && retryPending && row.attempts < MAX_ATTEMPTS) {
      const backoff = Math.min(5 * 60_000, 15_000 * 2 ** Math.max(0, row.attempts - 1));
      const nextAttemptAt = new Date(Date.now() + backoff);
      const retryUpdate = await AlertOutbox.updateOne({ _id: row._id, leaseId: row.leaseId, status: "LEASED" }, {
        $set: { status: "PENDING", dueAt: nextAttemptAt, nextAttemptAt, leaseId: null, leaseUntil: null, taskName: null, taskEnqueuedAt: null, lastError: "Some FCM recipient sends are retryable" },
        $unset: { resolvedExpireAt: 1 },
        $inc: { taskGeneration: 1 },
      });
      if (retryUpdate.modifiedCount > 0) {
        void enqueueAlertTask(String(row._id)).catch((error) => console.error("[ORDER_ALERT_TASKS] retry enqueue failed", String(row._id), error instanceof Error ? error.message : "unknown"));
      }
      return { claimed: true, retryScheduled: true };
    }
    await AlertOutbox.updateOne({ _id: row._id, leaseId: row.leaseId }, {
      $set: {
        // SENT means every eligible recipient has an accepted/invalid terminal outcome.
        // PARTIAL records that at least one device was accepted while other devices failed.
        status: acceptedCount > 0
          ? (latestResults.some((result: any) => result.status !== "ACCEPTED_BY_FCM") ? "PARTIAL" : "SENT")
          : "FAILED",
        sentAt: acceptedCount > 0 ? new Date() : null,
        leaseId: null,
        leaseUntil: null,
        lastError: retryableFailure && retryPending
          ? (acceptedCount > 0 ? "Some recipients accepted; other recipient retries exhausted" : "Retry attempts exhausted")
          : acceptedCount > 0 && latestResults.some((result: any) => result.status === "INVALID")
            ? "Some registered device tokens were invalid and deactivated"
            : acceptedCount > 0 ? null : "No token was accepted by FCM",
        ...(row.event !== "REMINDER_OWNER" && acceptedCount > 0 && !retryPending
          ? { resolvedExpireAt: new Date(Date.now() + OUTBOX_RETENTION_MS) }
          : {}),
      },
      ...(row.event === "REMINDER_OWNER" || retryPending ? { $unset: { resolvedExpireAt: 1 } } : {}),
    });
    return { claimed: true, sent: acceptedCount > 0, failed: acceptedCount === 0 };
  } catch (error) {
    const safeMessage = "ORDER_ALERT_DISPATCH_FAILED";
    const current = await AlertOutbox.findOne({ _id: row._id, leaseId: row.leaseId, status: "LEASED" }).select("attempts").lean();
    if (!current) return { claimed: true, failed: true, leaseLost: true };
    if (Number(current.attempts ?? 0) < MAX_ATTEMPTS) {
      const nextAttemptAt = new Date(Date.now() + Math.min(300_000, 15_000 * 2 ** Math.max(0, row.attempts - 1)));
      const retryUpdate = await AlertOutbox.updateOne({ _id: row._id, leaseId: row.leaseId, status: "LEASED" }, {
        $set: { status: "PENDING", dueAt: nextAttemptAt, nextAttemptAt, leaseId: null, leaseUntil: null, taskName: null, taskEnqueuedAt: null, lastError: safeMessage },
        $unset: { resolvedExpireAt: 1 },
        $inc: { taskGeneration: 1 },
      });
      if (retryUpdate.modifiedCount > 0) {
        void enqueueAlertTask(String(row._id)).catch((enqueueError) => console.error("[ORDER_ALERT_TASKS] retry enqueue failed", enqueueError instanceof Error ? enqueueError.message : "unknown"));
      }
    } else {
      await AlertOutbox.updateOne({ _id: row._id, leaseId: row.leaseId, status: "LEASED" }, {
        $set: { status: "FAILED", leaseId: null, leaseUntil: null, lastError: safeMessage },
        $unset: { resolvedExpireAt: 1 },
      });
    }
    return { claimed: true, failed: true };
  }
};

export const handleTaskDispatch = async (outboxId: string, generation: number) =>
  dispatchAlertOutbox(outboxId, generation);

export const createTestAlertForDevice = async (adminId: string) => {
  const device = await RestaurantDevice.findOne({ adminId, active: true, token: { $exists: true, $ne: "" } }).sort({ lastSeenAt: -1 }).lean();
  if (!device?.token) throw new Error("No active registered device found for this account");
  const data = {
    type: "TEST_ORDER_ALERT",
    event: "TEST",
    eventId: `test-${crypto.randomUUID()}`,
    version: "1",
    orderId: `TEST-${crypto.randomUUID()}`,
    outletId: device.outletId ? String(device.outletId) : "",
    timestamp: String(Date.now()),
  };
  await getFirebaseMessaging().send({
    token: device.token,
    data,
    android: { priority: "high", ttl: 20_000 },
  });
  return { acceptedByFcm: true };
};
