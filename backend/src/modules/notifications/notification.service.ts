import crypto from "node:crypto";
import mongoose from "mongoose";
import { getFirebaseMessaging } from "../../config/firebaseAdmin.js";
import { CustomerDevice } from "../customers/customerDevice.model.js";
import Customer from "../customers/customer.model.js";
import { Order } from "../orders/order.model.js";
import { Outlet } from "../outlets/outlet.model.js";
import { notificationQualifyingOrderMatch, resolveNotificationAudience, getRecipientsForCustomer, type NotificationAudienceInput, type NotificationRecipient } from "./notification.audience.js";
import { NotificationCampaign } from "./notificationCampaign.model.js";
import { NotificationAutomation, NotificationAutomationRun } from "./notificationAutomation.model.js";
import { NotificationReviewSettings, NotificationReviewReminder } from "./notificationReview.model.js";
import { NotificationDelivery } from "./notificationDelivery.model.js";
import { NotificationHistory } from "./notificationHistory.model.js";
import { deleteNotificationAsset, notificationAssetUrl, verifyNotificationAsset } from "./notification.storage.js";

const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.pizzawithyaar";
const REVIEW_URL = "https://play.google.com/store/apps/details?id=com.pizzawithyaar&showAllReviews=true";
const TIME_ZONE = "Asia/Kolkata";

type CampaignInput = {
  title: string;
  body: string;
  category: string;
  audience: NotificationAudienceInput;
  outletIds: string[];
  allOutlets?: boolean;
  couponCode?: string;
  discountInfo?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  appDestination?: string;
  imageUrl?: string;
  imageAssetKey?: string;
  scheduledAt?: string | Date | null;
};

type NotificationMessage = {
  type: "PWY_MARKETING" | "PWY_REVIEW";
  title: string;
  body: string;
  data: Record<string, string>;
  imageUrl?: string;
};

const asString = (value: unknown): string => String(value ?? "").trim();
const hashToken = (token: string): string => crypto.createHash("sha256").update(token).digest("hex");
const validObjectId = (value: string): boolean => mongoose.Types.ObjectId.isValid(value);

export const getIndiaDateTime = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? "00";
  return {
    localDate: `${get("year")}-${get("month")}-${get("day")}`,
    localTime: `${get("hour")}:${get("minute")}`,
    year: Number(get("year")), month: Number(get("month")), day: Number(get("day")),
  };
};

export const nextIndiaScheduleDate = (time: string, now = new Date()): Date => {
  const parsed = /^(\d{2}):(\d{2})$/.exec(time);
  if (!parsed) throw new Error("Time must be HH:mm");
  const current = getIndiaDateTime(now);
  const hour = Number(parsed[1]);
  const minute = Number(parsed[2]);
  let day = current.day;
  let month = current.month;
  let year = current.year;
  // Always choose a strictly future occurrence when an automation is saved.
  if (time <= current.localTime) {
    const next = new Date(Date.UTC(year, month - 1, day + 1));
    year = next.getUTCFullYear(); month = next.getUTCMonth() + 1; day = next.getUTCDate();
  }
  // Asia/Kolkata is UTC+05:30 (no DST).
  return new Date(Date.UTC(year, month - 1, day, hour, minute) - 330 * 60_000);
};

const validateNotificationAsset = async (imageUrl?: string, imageAssetKey?: string): Promise<void> => {
  const url = asString(imageUrl);
  const key = asString(imageAssetKey);
  if (!url && !key) return;
  const match = /^webp\/notifications\/([a-f0-9]{64})\.webp$/.exec(key);
  if (!match || !url || url !== notificationAssetUrl(key)) {
    throw new Error("Notification images must use a verified optimized WebP asset from the configured R2 bucket");
  }
  await verifyNotificationAsset(key, match[1]);
};

const validateMessage = (input: CampaignInput): void => {
  if (!asString(input.title) || asString(input.title).length > 80) throw new Error("Title is required and must be at most 80 characters");
  if (!asString(input.body) || asString(input.body).length > 240) throw new Error("Message is required and must be at most 240 characters");
  const allowed = ["offers_deals_flash_sales", "coupon_announcement", "menu_launch", "store_alert", "app_update", "other"];
  if (!allowed.includes(input.category)) throw new Error("Invalid notification category");
  if (input.category === "coupon_announcement" && (!asString(input.couponCode) || !asString(input.discountInfo))) {
    throw new Error("Coupon announcements require a coupon code and discount information");
  }
  if (input.category === "app_update") {
    input.ctaLabel = "Update App";
    input.ctaUrl = PLAY_STORE_URL;
  }
  if (input.ctaUrl) {
    let url: URL;
    try { url = new URL(input.ctaUrl); } catch { throw new Error("CTA URL must be a valid HTTPS URL"); }
    if (url.protocol !== "https:" || url.username || url.password || !url.hostname) throw new Error("CTA URL must be a safe HTTPS URL without embedded credentials");
  }
};

export const validateOutletSelection = async (
  role: "owner" | "manager",
  assignedOutletId: string | null | undefined,
  requestedOutletIds: string[],
  allOutlets: boolean,
): Promise<string[]> => {
  if (role === "manager") {
    if (!assignedOutletId || !validObjectId(assignedOutletId)) throw new Error("Manager is not assigned to an outlet");
    if (allOutlets || (requestedOutletIds.length > 0 && requestedOutletIds.some(id => id !== assignedOutletId))) {
      throw new Error("Managers can manage notifications only for their assigned outlet");
    }
    const found = await Outlet.exists({ _id: assignedOutletId, active: true });
    if (!found) throw new Error("Assigned outlet is not active");
    return [assignedOutletId];
  }

  if (allOutlets) {
    const outlets = await Outlet.find({ active: true }).select("_id").lean();
    if (!outlets.length) throw new Error("No active outlets are available");
    return outlets.map(outlet => String(outlet._id));
  }
  const ids = [...new Set(requestedOutletIds.map(id => asString(id)).filter(Boolean))];
  if (!ids.length || ids.some(id => !validObjectId(id))) throw new Error("Select at least one valid outlet");
  const found = await Outlet.find({ _id: { $in: ids }, active: true }).select("_id").lean();
  if (found.length !== ids.length) throw new Error("One or more selected outlets are unavailable");
  return ids;
};

export const getAdminOutletScope = async (
  role: "owner" | "manager",
  assignedOutletId: string | null | undefined,
  queryOutletId?: string,
): Promise<string[]> => {
  if (role === "manager") {
    if (!assignedOutletId) throw new Error("Manager is not assigned to an outlet");
    if (queryOutletId && queryOutletId !== "all" && queryOutletId !== assignedOutletId) throw new Error("Access to another outlet is not permitted");
    return [assignedOutletId];
  }
  if (!queryOutletId || queryOutletId === "all") {
    return (await Outlet.find({ active: true }).select("_id").lean()).map(item => String(item._id));
  }
  if (!validObjectId(queryOutletId)) throw new Error("Invalid outlet selection");
  if (!(await Outlet.exists({ _id: queryOutletId }))) throw new Error("Outlet not found");
  return [queryOutletId];
};

const campaignOutletScopeFilter = (allowedOutletIds: string[], managerOutletId?: string) =>
  managerOutletId
    ? { outletIds: { $all: [new mongoose.Types.ObjectId(managerOutletId)], $size: 1 } }
    : { outletIds: { $in: allowedOutletIds } };

const buildCampaignMessage = (campaign: any): NotificationMessage => ({
  type: "PWY_MARKETING",
  title: String(campaign.title),
  body: campaign.category === "coupon_announcement"
    ? [String(campaign.body), campaign.couponCode ? `Code: ${String(campaign.couponCode)}` : "", campaign.discountInfo ? String(campaign.discountInfo) : ""].filter(Boolean).join(" · ").slice(0, 240)
    : String(campaign.body),
  imageUrl: campaign.imageUrl || undefined,
  data: {
    type: "PWY_MARKETING",
    campaignId: String(campaign._id),
    category: String(campaign.category ?? "other"),
    couponCode: String(campaign.couponCode ?? ""),
    discountInfo: String(campaign.discountInfo ?? ""),
    ctaLabel: String(campaign.ctaLabel ?? ""),
    ctaUrl: String(campaign.ctaUrl ?? ""),
    appDestination: String(campaign.appDestination ?? ""),
    imageUrl: String(campaign.imageUrl ?? ""),
  },
});

const ensureDeliveryRows = async (
  sourceType: "campaign" | "automation" | "review",
  sourceId: string,
  outletId: string,
  recipients: NotificationRecipient[],
  message: NotificationMessage,
): Promise<string[]> => {
  if (!recipients.length) return [];
  const operations = recipients.map(recipient => ({
    updateOne: {
      filter: { dedupeKey: `${sourceType}:${sourceId}:${hashToken(recipient.token)}` },
      update: {
        $setOnInsert: {
          dedupeKey: `${sourceType}:${sourceId}:${hashToken(recipient.token)}`,
          sourceType,
          sourceId: new mongoose.Types.ObjectId(sourceId),
          ...(recipient.outletId || outletId ? { outletId: new mongoose.Types.ObjectId(recipient.outletId || outletId) } : {}),
          customerId: new mongoose.Types.ObjectId(recipient.customerId),
          token: recipient.token,
          notificationMessage: message,
          status: "pending",
          attempts: 0,
          nextAttemptAt: new Date(),
        },
      },
      upsert: true,
    },
  }));
  // Duplicate scheduler invocations converge on the unique idempotency key.
  try {
    await NotificationDelivery.bulkWrite(operations as any, { ordered: false });
  } catch (error) {
    const bulkError = error as { code?: number; writeErrors?: Array<{ code?: number }> };
    const codes = [bulkError.code, ...(bulkError.writeErrors ?? []).map(item => item.code)].filter((code): code is number => typeof code === "number");
    // Concurrent scheduler invocations can race to upsert the same unique
    // delivery key. Duplicate-key writes are expected; all other DB errors
    // still fail the dispatch and are retried by the scheduler.
    if (!codes.length || codes.some(code => code !== 11000)) throw error;
  }
  return recipients.map(recipient => `${sourceType}:${sourceId}:${hashToken(recipient.token)}`);
};

const sendPendingDeliveries = async (dedupeKeys?: string[]) => {
  const now = new Date();
  // Recover delivery claims left behind when a Cloud Run instance is stopped
  // during an FCM request. The unique delivery key and atomic claim prevent
  // overlapping scheduler invocations from creating another queue item.
  await NotificationDelivery.updateMany(
    { status: "sending", leaseUntil: { $lte: now } },
    { $set: { status: "pending", nextAttemptAt: now, leaseUntil: null, lastError: "Recovered an expired notification delivery lease" } },
  );
  const query: Record<string, unknown> = {
    status: "pending",
    nextAttemptAt: { $lte: now },
  };
  if (dedupeKeys) query.dedupeKey = { $in: dedupeKeys };
  const pending = await NotificationDelivery.find(query).sort({ createdAt: 1 }).limit(2500).lean();
  const groups = new Map<string, typeof pending>();
  for (const row of pending) {
    const key = JSON.stringify(row.notificationMessage ?? {});
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  let delivered = 0;
  let failed = 0;
  let deferred = 0;
  for (const rows of groups.values()) {
    const message = rows[0].notificationMessage as NotificationMessage;
    for (let offset = 0; offset < rows.length; offset += 500) {
      const chunk = rows.slice(offset, offset + 500);
      const claimed = [] as typeof chunk;
      for (const row of chunk) {
        const lock = await NotificationDelivery.findOneAndUpdate(
          { _id: row._id, status: "pending", nextAttemptAt: { $lte: new Date() } },
          { $set: { status: "sending", leaseUntil: new Date(Date.now() + 10 * 60_000) }, $inc: { attempts: 1 } },
          { new: true },
        ).lean();
        if (lock) claimed.push(lock as (typeof chunk)[number]);
      }
      if (!claimed.length) continue;
      try {
        const messaging = getFirebaseMessaging();
        const response = await messaging.sendEachForMulticast({
          tokens: claimed.map(item => item.token),
          notification: {
            title: message.title,
            body: message.body,
            ...(message.imageUrl ? { imageUrl: message.imageUrl } : {}),
          },
          data: message.data,
          android: {
            priority: "normal",
            notification: {
              icon: "ic_stat_pwy_notification",
              ...(message.imageUrl ? { imageUrl: message.imageUrl } : {}),
            },
          },
          apns: { payload: { aps: { sound: "default" } } },
        });
        for (let index = 0; index < response.responses.length; index += 1) {
          const result = response.responses[index];
          const delivery = claimed[index];
          if (result.success) {
            delivered += 1;
            await NotificationDelivery.updateOne(
              { _id: delivery._id, status: "sending" },
              { $set: { status: "accepted", leaseUntil: null, messageId: result.messageId ?? "", sentAt: new Date(), lastError: "" } },
            );
          } else {
            const code = result.error?.code ?? "messaging/unknown-error";
            const invalidToken = code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token";
            if (invalidToken) {
              failed += 1;
              await CustomerDevice.updateOne({ token: delivery.token }, { $set: { active: false } });
              await NotificationDelivery.updateOne({ _id: delivery._id }, { $set: { status: "failed", leaseUntil: null, lastError: code } });
            } else if (Number(delivery.attempts ?? 0) < 5) {
              deferred += 1;
              const delayMs = Math.min(60 * 60_000, 60_000 * 2 ** Math.max(0, Number(delivery.attempts ?? 1) - 1));
              await NotificationDelivery.updateOne({ _id: delivery._id }, { $set: { status: "pending", leaseUntil: null, nextAttemptAt: new Date(Date.now() + delayMs), lastError: code } });
            } else {
              failed += 1;
              await NotificationDelivery.updateOne({ _id: delivery._id }, { $set: { status: "failed", leaseUntil: null, lastError: code } });
            }
          }
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message.slice(0, 300) : "FCM temporarily unavailable";
        for (const delivery of claimed) {
          if (Number(delivery.attempts ?? 0) < 5) {
            deferred += 1;
            const delayMs = Math.min(60 * 60_000, 60_000 * 2 ** Math.max(0, Number(delivery.attempts ?? 1) - 1));
            await NotificationDelivery.updateOne({ _id: delivery._id }, { $set: { status: "pending", leaseUntil: null, nextAttemptAt: new Date(Date.now() + delayMs), lastError: reason } });
          } else {
            failed += 1;
            await NotificationDelivery.updateOne({ _id: delivery._id }, { $set: { status: "failed", leaseUntil: null, lastError: reason } });
          }
        }
      }
    }
  }
  return { delivered, failed, deferred };
};

const summarizeSource = async (sourceType: string, sourceId: string) => {
  const rows = await NotificationDelivery.aggregate([
    { $match: { sourceType, sourceId: new mongoose.Types.ObjectId(sourceId) } },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  const counts: Record<string, number> = {};
  for (const row of rows) counts[String(row._id)] = Number(row.count);
  const acceptedByFcmCount = (counts.accepted ?? 0) + (counts.sent ?? 0);
  return {
    deviceCount: Object.values(counts).reduce((sum, value) => sum + value, 0),
    acceptedByFcmCount,
    deliveredCount: acceptedByFcmCount, // retained only for older Admin/API consumers
    deviceDeliveredCount: counts.device_delivered ?? 0,
    failedCount: counts.failed ?? 0,
    queuedCount: counts.pending ?? 0,
    submittedToFcmCount: counts.sending ?? 0,
    pendingCount: (counts.pending ?? 0) + (counts.sending ?? 0),
  };
};

const summarizeSourceByOutlet = async (sourceType: string, sourceId: string) => {
  const rows = await NotificationDelivery.aggregate([
    { $match: { sourceType, sourceId: new mongoose.Types.ObjectId(sourceId), outletId: { $ne: null } } },
    { $group: { _id: "$outletId", customerIds: { $addToSet: "$customerId" }, statuses: { $push: "$status" }, deviceCount: { $sum: 1 } } },
  ]);
  return rows.map((row: any) => {
    const statuses = row.statuses as string[];
    const accepted = statuses.filter(status => status === "accepted" || status === "sent").length;
    const failed = statuses.filter(status => status === "failed").length;
    const queued = statuses.filter(status => status === "pending" || status === "sending").length;
    const deviceDelivered = statuses.filter(status => status === "device_delivered").length;
    return {
      outletId: String(row._id), recipientCount: (row.customerIds as unknown[]).length,
      counts: { deviceCount: row.deviceCount, acceptedByFcmCount: accepted, deliveredCount: accepted, deviceDeliveredCount: deviceDelivered, failedCount: failed, queuedCount: statuses.filter(status => status === "pending").length, submittedToFcmCount: statuses.filter(status => status === "sending").length, pendingCount: queued },
    };
  });
};

const upsertHistory = async (input: {
  sourceType: "campaign" | "automation" | "review";
  sourceId: string;
  outletId?: string | null;
  scope?: "specific_outlet" | "all_outlets" | "outlet_attributed";
  title: string;
  body: string;
  category?: string;
  localDate?: string;
  recipientCount: number;
  imageUrl?: string;
  counts: { deviceCount: number; deliveredCount: number; acceptedByFcmCount?: number; deviceDeliveredCount?: number; failedCount: number; queuedCount?: number; submittedToFcmCount?: number; pendingCount: number };
}) => {
  const accepted = input.counts.acceptedByFcmCount ?? input.counts.deliveredCount;
  const scope = input.scope ?? "specific_outlet";
  const outletId = input.outletId ? new mongoose.Types.ObjectId(input.outletId) : null;
  await NotificationHistory.updateOne(
    { sourceType: input.sourceType, sourceId: input.sourceId, outletId, scope, localDate: input.localDate ?? "" },
    {
      $set: {
        title: input.title,
        body: input.body,
        category: input.category ?? "",
        scope,
        outletId,
        status: input.counts.pendingCount > 0 || (accepted > 0 && input.counts.failedCount > 0)
          ? "partial"
          : accepted > 0
            ? "sent"
            : input.counts.deviceCount === 0
              ? "no_recipients"
              : "failed",
        recipientCount: input.recipientCount,
        deviceCount: input.counts.deviceCount,
        deliveredCount: accepted,
        acceptedByFcmCount: accepted,
        deviceDeliveredCount: input.counts.deviceDeliveredCount ?? 0,
        queuedCount: input.counts.queuedCount ?? input.counts.pendingCount,
        submittedToFcmCount: input.counts.submittedToFcmCount ?? 0,
        failedCount: input.counts.failedCount,
        imageUrl: input.imageUrl ?? "",
        sentAt: new Date(),
      },
    },
    { upsert: true },
  );
};

export const createCampaign = async (input: CampaignInput, adminId: string, outletIds: string[], mode: "draft" | "scheduled") => {
  validateMessage(input);
  if (!outletIds.length) throw new Error("Campaign outlet scope is required");
  await validateNotificationAsset(input.imageUrl, input.imageAssetKey);
  let scheduledAt: Date | null = null;
  if (mode === "scheduled") {
    scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;
    if (!scheduledAt || Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) throw new Error("Choose a future schedule date and time");
  }
  const audience = input.audience ?? { type: "existing_customers" };
  if (!["existing_customers", "first_time_buyers", "repeat_customers", "frequent_customers", "high_value_customers", "lapsed_customers"].includes(String(audience.type))) {
    throw new Error("Unsupported notification audience. Select an outlet-order customer segment.");
  }
  const campaign = await NotificationCampaign.create({
    title: input.title.trim(), body: input.body.trim(), category: input.category,
    outletIds, allOutlets: Boolean(input.allOutlets), audience, couponCode: input.couponCode?.trim() ?? "", discountInfo: input.discountInfo?.trim() ?? "",
    ctaLabel: input.ctaLabel?.trim() ?? "", ctaUrl: input.ctaUrl?.trim() ?? "",
    appDestination: input.appDestination ?? "", imageUrl: input.imageUrl ?? "", imageAssetKey: input.imageAssetKey ?? "",
    status: mode, scheduledAt, nextAttemptAt: mode === "scheduled" ? scheduledAt : null,
    createdBy: adminId, updatedBy: adminId,
  });
  return campaign;
};

export const previewCampaignAudience = async (audience: NotificationAudienceInput, outletIds: string[], allOutlets = false) =>
  resolveNotificationAudience(audience, outletIds, { allOutlets });

export const updateCampaign = async (campaignId: string, input: Partial<CampaignInput>, adminId: string, allowedOutletIds: string[], newOutletIds?: string[], managerOutletId?: string) => {
  if (!validObjectId(campaignId)) throw new Error("Invalid campaign ID");
  const campaign = await NotificationCampaign.findOne({ _id: campaignId, ...campaignOutletScopeFilter(allowedOutletIds, managerOutletId) });
  if (!campaign) throw new Error("Campaign not found");
  if (!["draft", "scheduled"].includes(String(campaign.status))) throw new Error("Only draft or scheduled campaigns can be edited");
  const oldAssetKey = String(campaign.imageAssetKey ?? "");
  const next = { ...campaign.toObject(), ...input } as CampaignInput;
  validateMessage(next);
  if (input.imageUrl !== undefined || input.imageAssetKey !== undefined) {
    await validateNotificationAsset(input.imageUrl ?? campaign.imageUrl, input.imageAssetKey ?? campaign.imageAssetKey);
  }
  if (newOutletIds) {
    if (!newOutletIds.length) throw new Error("Campaign outlet scope is required");
    campaign.outletIds = newOutletIds.map(id => new mongoose.Types.ObjectId(id)) as any;
  }
  if (input.allOutlets !== undefined) campaign.allOutlets = Boolean(input.allOutlets);
  if (input.scheduledAt !== undefined) {
    const date = input.scheduledAt ? new Date(input.scheduledAt) : null;
    if (date && (Number.isNaN(date.getTime()) || date.getTime() <= Date.now())) throw new Error("Choose a future schedule date and time");
    campaign.scheduledAt = date;
    campaign.status = date ? "scheduled" : "draft";
    campaign.nextAttemptAt = date;
  }
  if (input.title !== undefined) campaign.title = input.title.trim();
  if (input.body !== undefined) campaign.body = input.body.trim();
  if (input.category !== undefined) campaign.category = input.category as any;
  if (input.audience !== undefined) campaign.audience = input.audience as any;
  if (input.couponCode !== undefined) campaign.couponCode = input.couponCode.trim();
  if (input.discountInfo !== undefined) campaign.discountInfo = input.discountInfo.trim();
  if (input.ctaLabel !== undefined) campaign.ctaLabel = input.ctaLabel;
  if (input.ctaUrl !== undefined) campaign.ctaUrl = input.ctaUrl;
  if (input.appDestination !== undefined) campaign.appDestination = input.appDestination;
  if (input.imageUrl !== undefined) campaign.imageUrl = input.imageUrl;
  if (input.imageAssetKey !== undefined) campaign.imageAssetKey = input.imageAssetKey;
  if (campaign.category === "app_update") {
    campaign.ctaLabel = "Update App";
    campaign.ctaUrl = PLAY_STORE_URL;
  }
  campaign.updatedBy = new mongoose.Types.ObjectId(adminId) as any;
  await campaign.save();
  const newAssetKey = String(campaign.imageAssetKey ?? "");
  if (oldAssetKey && oldAssetKey !== newAssetKey) {
    const imageUrlPattern = new RegExp(`${oldAssetKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
    const [campaignRef, automationRef, historyRef, deliveryRef] = await Promise.all([
      NotificationCampaign.exists({ imageAssetKey: oldAssetKey }),
      NotificationAutomation.exists({ imageAssetKey: oldAssetKey }),
      NotificationHistory.exists({ imageUrl: imageUrlPattern }),
      NotificationDelivery.exists({ "notificationMessage.imageUrl": imageUrlPattern, status: { $in: ["pending", "sending"] } }),
    ]);
    if (!campaignRef && !automationRef && !historyRef && !deliveryRef) {
      try { await deleteNotificationAsset(oldAssetKey); } catch (error) { console.warn("[NOTIFICATIONS] orphan asset cleanup failed", error); }
    }
  }
  return campaign;
};

const dispatchCampaign = async (campaign: any): Promise<void> => {
  const outletIds = campaign.outletIds.map((id: unknown) => String(id));
  // Scope is explicit and persisted. Matching every current outlet does not
  // implicitly turn a specific multi-outlet campaign into a global campaign.
  const allOutlets = campaign.allOutlets === true;
  const resolved = await resolveNotificationAudience(campaign.audience, outletIds, { allOutlets });
  const defaultOutletId = !allOutlets && outletIds.length === 1 ? outletIds[0] : null;
  const message = buildCampaignMessage(campaign);
  const keys = await ensureDeliveryRows("campaign", String(campaign._id), defaultOutletId ?? "", resolved.recipients, message);
  await sendPendingDeliveries(keys);
  const counts = await summarizeSource("campaign", String(campaign._id));
  campaign.recipientCount = resolved.audienceSize;
  campaign.deviceCount = counts.deviceCount;
  campaign.deliveredCount = counts.acceptedByFcmCount;
  campaign.acceptedByFcmCount = counts.acceptedByFcmCount;
  campaign.deviceDeliveredCount = counts.deviceDeliveredCount;
  campaign.queuedCount = counts.queuedCount;
  campaign.submittedToFcmCount = counts.submittedToFcmCount;
  campaign.failedCount = counts.failedCount;
  campaign.status = counts.pendingCount > 0
    ? "processing"
    : resolved.uniqueRecipientCount === 0
      ? "no_recipients"
      : counts.failedCount > 0 && counts.acceptedByFcmCount > 0
        ? "partial"
        : counts.failedCount > 0
          ? "failed"
          : counts.acceptedByFcmCount > 0
            ? "sent"
            : "no_recipients";
  campaign.lastError = resolved.uniqueRecipientCount === 0
    ? resolved.audienceSize === 0
      ? "No eligible customer accounts matched this audience and outlet scope"
      : "Eligible customers have no active registered FCM devices"
    : counts.failedCount > 0
      ? `${counts.failedCount} FCM delivery attempt(s) failed`
      : "";
  campaign.sentAt = counts.pendingCount > 0 ? null : new Date();
  campaign.nextAttemptAt = counts.pendingCount > 0 ? new Date(Date.now() + 60_000) : null;
  await campaign.save();

  if (allOutlets) {
    // Global campaign totals are stored exactly once; only deliveries whose
    // recipient has a unique, defensible outlet attribution get outlet rows.
    await upsertHistory({
      sourceType: "campaign", sourceId: String(campaign._id), outletId: null, scope: "all_outlets",
      title: campaign.title, body: campaign.body, category: campaign.category,
      recipientCount: resolved.audienceSize, imageUrl: campaign.imageUrl, counts,
    });
    const outletSummaries = await summarizeSourceByOutlet("campaign", String(campaign._id));
    for (const row of outletSummaries) {
      await upsertHistory({
        sourceType: "campaign", sourceId: String(campaign._id), outletId: row.outletId, scope: "outlet_attributed",
        title: campaign.title, body: campaign.body, category: campaign.category,
        recipientCount: row.recipientCount, imageUrl: campaign.imageUrl, counts: row.counts,
      });
    }
  } else {
    const outletSummaries = await summarizeSourceByOutlet("campaign", String(campaign._id));
    for (const row of outletSummaries) {
      await upsertHistory({
        sourceType: "campaign", sourceId: String(campaign._id), outletId: row.outletId, scope: "specific_outlet",
        title: campaign.title, body: campaign.body, category: campaign.category,
        recipientCount: row.recipientCount, imageUrl: campaign.imageUrl, counts: row.counts,
      });
    }
    // Keep a zero-recipient or unattributable specific-scope campaign distinct
    // from a true All Outlets campaign. Never label a specific selection global.
    if (!outletSummaries.length) {
      await upsertHistory({
        sourceType: "campaign", sourceId: String(campaign._id), outletId: defaultOutletId, scope: "specific_outlet",
        title: campaign.title, body: campaign.body, category: campaign.category,
        recipientCount: resolved.audienceSize, imageUrl: campaign.imageUrl, counts,
      });
    }
  }
};

export const sendCampaignNow = async (campaignId: string, allowedOutletIds: string[], managerOutletId?: string) => {
  const campaign = await NotificationCampaign.findOne({ _id: campaignId, ...campaignOutletScopeFilter(allowedOutletIds, managerOutletId) });
  if (!campaign) throw new Error("Campaign not found");
  if (!["draft", "scheduled", "processing"].includes(String(campaign.status))) throw new Error("Campaign cannot be sent in its current state");
  campaign.status = "processing";
  campaign.nextAttemptAt = new Date(Date.now() + 5 * 60_000);
  await campaign.save();
  await dispatchCampaign(campaign);
  return campaign;
};

export const cancelCampaign = async (campaignId: string, allowedOutletIds: string[], managerOutletId?: string) => {
  const campaign = await NotificationCampaign.findOne({ _id: campaignId, ...campaignOutletScopeFilter(allowedOutletIds, managerOutletId), status: "scheduled" });
  if (!campaign) throw new Error("Scheduled campaign not found or already processed");
  campaign.status = "cancelled";
  campaign.nextAttemptAt = null;
  await campaign.save();
  return campaign;
};

export const saveAutomation = async (input: {
  type: "shop_opening" | "dinner"; enabled: boolean; scheduleTime: string; title: string; body: string;
  audience: NotificationAudienceInput; imageUrl?: string; imageAssetKey?: string;
}, outletId: string, adminId: string) => {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.scheduleTime)) throw new Error("Select a valid daily time");
  if (input.type === "dinner" && input.scheduleTime >= "19:00") throw new Error("Dinner notification time must be strictly before 7:00 PM");
  if (!asString(input.title) || !asString(input.body)) throw new Error("Automation title and message are required");
  if (!["existing_customers", "first_time_buyers", "repeat_customers", "frequent_customers", "high_value_customers", "lapsed_customers"].includes(String(input.audience?.type ?? ""))) {
    throw new Error("Unsupported notification audience. Select an outlet-order customer segment.");
  }
  await validateNotificationAsset(input.imageUrl, input.imageAssetKey);
  const nextRunAt = input.enabled ? nextIndiaScheduleDate(input.scheduleTime) : null;
  const previous = await NotificationAutomation.findOne({ outletId, type: input.type }).select("imageAssetKey").lean();
  const saved = await NotificationAutomation.findOneAndUpdate(
    { outletId, type: input.type },
    { $set: {
      enabled: Boolean(input.enabled), scheduleTime: input.scheduleTime, title: input.title.trim(), body: input.body.trim(),
      audience: input.audience, imageUrl: input.imageUrl ?? "", imageAssetKey: input.imageAssetKey ?? "", nextRunAt,
      updatedBy: adminId,
    } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  const oldAssetKey = String(previous?.imageAssetKey ?? "");
  const newAssetKey = String(saved?.imageAssetKey ?? "");
  if (oldAssetKey && oldAssetKey !== newAssetKey) {
    const imageUrlPattern = new RegExp(`${oldAssetKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
    const [campaignRef, automationRef, historyRef, deliveryRef] = await Promise.all([
      NotificationCampaign.exists({ imageAssetKey: oldAssetKey }),
      NotificationAutomation.exists({ imageAssetKey: oldAssetKey }),
      NotificationHistory.exists({ imageUrl: imageUrlPattern }),
      NotificationDelivery.exists({ "notificationMessage.imageUrl": imageUrlPattern, status: { $in: ["pending", "sending"] } }),
    ]);
    if (!campaignRef && !automationRef && !historyRef && !deliveryRef) {
      try { await deleteNotificationAsset(oldAssetKey); } catch (error) { console.warn("[NOTIFICATIONS] orphan automation asset cleanup failed", error); }
    }
  }
  return saved;
};

export const saveReviewSettings = async (input: { enabled: boolean; delayMinutes: number; title?: string; body?: string }, outletId: string, adminId: string) => {
  if (![30, 45, 60].includes(Number(input.delayMinutes))) throw new Error("Review reminder must be 30, 45 or 60 minutes");
  const title = asString(input.title) || "Enjoyed your Pizza With Yaar order?";
  const body = asString(input.body) || "Share your experience and help us serve you better.";
  if (title.length > 80 || body.length > 240) throw new Error("Review title/body exceeds notification length limits");
  return NotificationReviewSettings.findOneAndUpdate(
    { outletId },
    { $set: { enabled: Boolean(input.enabled), delayMinutes: Number(input.delayMinutes), title, body, updatedBy: adminId } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
};

const AUTOMATION_EXECUTION_WINDOW_MS = 5 * 60_000;

const skipAutomationOccurrence = async (automation: any, scheduledAt: Date, localDate: string, reason: string) => {
  try {
    await NotificationAutomationRun.create({
      automationId: automation._id, outletId: automation.outletId, localDate,
      status: "skipped", lastError: reason,
    });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    await NotificationAutomationRun.updateOne(
      { automationId: automation._id, outletId: automation.outletId, localDate, status: { $nin: ["sent", "failed"] } },
      { $set: { status: "skipped", nextAttemptAt: null, lastError: reason } },
    );
  }
  automation.lastRunLocalDate = localDate;
  automation.nextRunAt = nextIndiaScheduleDate(automation.scheduleTime, new Date(scheduledAt.getTime() + 60_000));
  await automation.save();
};

const dispatchAutomation = async (automation: any, localDate: string): Promise<void> => {
  let run;
  try {
    run = await NotificationAutomationRun.create({
      automationId: automation._id, outletId: automation.outletId, localDate, status: "processing",
    });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    run = await NotificationAutomationRun.findOne({ automationId: automation._id, outletId: automation.outletId, localDate });
    if (!run) return;
    if (run.status === "sent" || run.status === "failed" || run.status === "skipped") {
      automation.lastRunLocalDate = localDate;
      automation.nextRunAt = nextIndiaScheduleDate(automation.scheduleTime, new Date(Date.now() + 60_000));
      await automation.save();
      return;
    }
  }
  const outletId = String(automation.outletId);
  const resolved = await resolveNotificationAudience(automation.audience, [outletId]);
  const message: NotificationMessage = {
    type: "PWY_MARKETING", title: automation.title, body: automation.body, imageUrl: automation.imageUrl || undefined,
    data: { type: "PWY_MARKETING", campaignId: String(run._id), category: "daily_automation", ctaLabel: "", ctaUrl: "", appDestination: "home", imageUrl: automation.imageUrl ?? "" },
  };
  const keys = await ensureDeliveryRows("automation", String(run._id), outletId, resolved.recipients, message);
  await sendPendingDeliveries(keys);
  const counts = await summarizeSource("automation", String(run._id));
  run.recipientCount = resolved.audienceSize;
  run.deviceCount = counts.deviceCount;
  run.deliveredCount = counts.deliveredCount;
  run.failedCount = counts.failedCount;
  run.status = counts.pendingCount > 0 ? "retry" : counts.deliveredCount > 0 ? "sent" : "failed";
  run.nextAttemptAt = counts.pendingCount > 0 ? new Date(Date.now() + 60_000) : null;
  run.lastError = counts.pendingCount > 0 ? "Some messages are queued for retry" : "";
  await run.save();
  automation.lastRunLocalDate = localDate;
  automation.nextRunAt = nextIndiaScheduleDate(automation.scheduleTime, new Date(Date.now() + 60_000));
  await automation.save();
  await upsertHistory({
    sourceType: "automation", sourceId: String(run._id), outletId,
    title: automation.title, body: automation.body, category: automation.type, localDate,
    recipientCount: resolved.audienceSize, imageUrl: automation.imageUrl, counts,
  });
};

const createEligibleReviewReminders = async (now: Date): Promise<number> => {
  const settings = await NotificationReviewSettings.find({ enabled: true }).lean();
  let created = 0;
  for (const setting of settings) {
    const cutoff = new Date(now.getTime() - Number(setting.delayMinutes) * 60_000);
    const eligibleFrom = setting.updatedAt ?? setting.createdAt ?? new Date(0);
    const lookback = new Date(now.getTime() - 90 * 86400000);
    const orders = await Order.aggregate([
      { $match: {
        source: "customer_app", outletId: setting.outletId, customerId: { $exists: true, $ne: null },
        orderStatus: "completed", completedAt: { $gte: eligibleFrom > lookback ? eligibleFrom : lookback, $lte: cutoff },
        $or: [{ paymentMethod: { $ne: "upi" } }, { paymentMethod: "upi", paymentStatus: "paid" }],
      } },
      { $lookup: { from: NotificationReviewReminder.collection.name, localField: "_id", foreignField: "orderId", as: "reviewReminder" } },
      { $match: { reviewReminder: { $eq: [] } } },
      { $sort: { completedAt: 1 } },
      { $limit: 500 },
      { $project: { _id: 1, customerId: 1, outletId: 1, completedAt: 1 } },
    ]);
    for (const order of orders) {
      try {
        await NotificationReviewReminder.create({
          orderId: order._id, customerId: order.customerId, outletId: order.outletId,
          scheduledAt: new Date(new Date(order.completedAt ?? now).getTime() + Number(setting.delayMinutes) * 60_000),
          delayMinutes: Number(setting.delayMinutes),
          status: "pending", nextAttemptAt: now,
        });
        created += 1;
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
      }
    }
  }
  return created;
};

const dispatchReviewReminder = async (reminder: any): Promise<void> => {
  const skip = async (reason: string) => {
    reminder.status = "skipped";
    reminder.nextAttemptAt = null;
    reminder.lastError = reason;
    await reminder.save();
  };
  const [settings, order, customer, outlet] = await Promise.all([
    NotificationReviewSettings.findOne({ outletId: reminder.outletId, enabled: true }).lean(),
    Order.findOne({
      _id: reminder.orderId,
      customerId: reminder.customerId,
      outletId: reminder.outletId,
      source: "customer_app",
      orderStatus: "completed",
      completedAt: { $exists: true, $ne: null },
      $or: [{ paymentMethod: { $ne: "upi" } }, { paymentMethod: "upi", paymentStatus: "paid" }],
    }).select("_id customerId outletId source orderStatus completedAt paymentMethod paymentStatus").lean(),
    Customer.findOne({ _id: reminder.customerId, active: true }).select("_id").lean(),
    Outlet.findOne({ _id: reminder.outletId, active: true }).select("_id").lean(),
  ]);
  if (!settings) return skip("Review reminders are disabled for this outlet");
  if (!outlet) return skip("Outlet is inactive");
  if (!order || !customer || !order.completedAt) return skip("Order or customer no longer meets review eligibility");

  const completedAt = new Date(order.completedAt).getTime();
  const scheduledAt = new Date(reminder.scheduledAt).getTime();
  const delayMinutes = Number(reminder.delayMinutes ?? 0);
  if (![30, 45, 60].includes(delayMinutes) || scheduledAt !== completedAt + delayMinutes * 60_000) {
    return skip("Review reminder no longer matches the completed order schedule");
  }

  const recipients = await getRecipientsForCustomer(String(reminder.customerId));
  if (!recipients.length) {
    reminder.status = "no_device";
    reminder.nextAttemptAt = null;
    reminder.lastError = "No active notification device is registered";
    await reminder.save();
    return;
  }
  const message: NotificationMessage = {
    type: "PWY_REVIEW", title: String(settings.title || "Enjoyed your Pizza With Yaar order?"),
    body: String(settings.body || "Share your experience and help us serve you better."),
    data: { type: "PWY_REVIEW", orderId: String(reminder.orderId), ctaLabel: "Write a Review", ctaUrl: REVIEW_URL, appDestination: "" },
  };
  const keys = await ensureDeliveryRows("review", String(reminder._id), String(reminder.outletId), recipients, message);
  await sendPendingDeliveries(keys);
  const counts = await summarizeSource("review", String(reminder._id));
  reminder.attempts = Number(reminder.attempts ?? 0) + 1;
  reminder.status = counts.pendingCount > 0 ? "processing" : counts.acceptedByFcmCount > 0 ? "sent" : "failed";
  reminder.nextAttemptAt = counts.pendingCount > 0 ? new Date(Date.now() + 60_000) : null;
  reminder.lastError = counts.pendingCount > 0 ? "Some messages are queued for retry" : "";
  await reminder.save();
  await upsertHistory({
    sourceType: "review", sourceId: String(reminder._id), outletId: String(reminder.outletId), scope: "specific_outlet",
    title: message.title, body: message.body, category: "feedback_review", localDate: "",
    recipientCount: 1, counts,
  });
};

const automationOccurrenceDate = (localDate: string, scheduleTime: string): Date | null => {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(scheduleTime);
  if (!dateMatch || !timeMatch) return null;
  return new Date(Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]), Number(timeMatch[1]), Number(timeMatch[2])) - 330 * 60_000);
};

const suppressStaleAutomationRetries = async (now: Date): Promise<void> => {
  const retryRuns = await NotificationAutomationRun.find({ status: { $in: ["retry", "processing"] } }).limit(500);
  for (const run of retryRuns) {
    const automation = await NotificationAutomation.findById(run.automationId).select("type scheduleTime enabled outletId title body imageUrl").lean();
    if (!automation) continue;
    const scheduledAt = automationOccurrenceDate(String(run.localDate), String(automation.scheduleTime));
    const localNow = getIndiaDateTime(now);
    const tooLate = !scheduledAt || now.getTime() - scheduledAt.getTime() > AUTOMATION_EXECUTION_WINDOW_MS || String(run.localDate) !== localNow.localDate;
    const dinnerCutoffPassed = automation.type === "dinner" && localNow.localTime >= "19:00";
    const outlet = await Outlet.findOne({ _id: automation.outletId, active: true }).select("_id").lean();
    if (automation.enabled && outlet && !tooLate && !dinnerCutoffPassed) continue;
    const reason = !outlet ? "Outlet is inactive; stale automation delivery suppressed" : !automation.enabled ? "Automation is disabled; queued delivery suppressed" : dinnerCutoffPassed ? "Dinner cutoff passed; stale delivery suppressed" : "Daily automation execution window expired; stale delivery suppressed";
    await NotificationDelivery.updateMany(
      { sourceType: "automation", sourceId: run._id, status: { $in: ["pending", "sending"] } },
      { $set: { status: "failed", lastError: reason, leaseUntil: null } },
    );
    const counts = await summarizeSource("automation", String(run._id));
    run.deviceCount = counts.deviceCount;
    run.deliveredCount = counts.acceptedByFcmCount;
    run.failedCount = counts.failedCount;
    run.status = "skipped";
    run.nextAttemptAt = null;
    run.lastError = reason;
    await run.save();
    await upsertHistory({
      sourceType: "automation", sourceId: String(run._id), outletId: String(run.outletId), scope: "specific_outlet",
      title: automation.title, body: automation.body, category: automation.type, localDate: run.localDate,
      recipientCount: run.recipientCount, imageUrl: automation.imageUrl, counts,
    });
  }
};

export const runNotificationScheduler = async () => {
  const now = new Date();
  const local = getIndiaDateTime(now);
  // Suppress expired daily automation retries before draining the durable
  // queue; otherwise a Cloud Scheduler outage could deliver a stale dinner.
  await suppressStaleAutomationRetries(now);
  // Drain due retries and recover expired delivery leases even when no new
  // campaign/automation/review job becomes due in this minute.
  await sendPendingDeliveries();
  let campaignsProcessed = 0;
  let automationsProcessed = 0;
  let remindersProcessed = 0;

  const dueCampaigns = await NotificationCampaign.find({
    $or: [
      { status: "scheduled", scheduledAt: { $lte: now } },
      { status: "processing", nextAttemptAt: { $lte: now } },
    ],
  }).sort({ scheduledAt: 1 }).limit(50);
  for (const campaign of dueCampaigns) {
    const claimed = await NotificationCampaign.findOneAndUpdate(
      { _id: campaign._id, status: campaign.status, ...(campaign.status === "scheduled" ? { scheduledAt: { $lte: now } } : { nextAttemptAt: { $lte: now } }) },
      { $set: { status: "processing", nextAttemptAt: new Date(Date.now() + 5 * 60_000) } },
      { new: true },
    );
    if (!claimed) continue;
    try { await dispatchCampaign(claimed); campaignsProcessed += 1; }
    catch (error) {
      claimed.lastError = error instanceof Error ? error.message.slice(0, 300) : "Notification dispatch failed";
      claimed.nextAttemptAt = new Date(Date.now() + 60_000);
      claimed.status = "processing";
      await claimed.save();
    }
  }

  const dueAutomations = await NotificationAutomation.find({ enabled: true, nextRunAt: { $lte: now } }).limit(100);
  for (const automation of dueAutomations) {
    const scheduledAt = new Date(automation.nextRunAt);
    const scheduledLocal = getIndiaDateTime(scheduledAt);
    const tooLate = now.getTime() - scheduledAt.getTime() > AUTOMATION_EXECUTION_WINDOW_MS;
    const previousLocalDate = scheduledLocal.localDate !== local.localDate;
    const dinnerCutoffPassed = automation.type === "dinner" && local.localTime >= "19:00";
    const outlet = await Outlet.findOne({ _id: automation.outletId, active: true }).select("_id").lean();
    if (tooLate || previousLocalDate || dinnerCutoffPassed || !outlet) {
      const reason = !outlet ? "Outlet is inactive" : dinnerCutoffPassed ? "Dinner automation missed the 7:00 PM cutoff" : "Scheduled occurrence was missed and has been skipped";
      await skipAutomationOccurrence(automation, scheduledAt, scheduledLocal.localDate, reason);
      automationsProcessed += 1;
      continue;
    }
    try { await dispatchAutomation(automation, scheduledLocal.localDate); automationsProcessed += 1; }
    catch (error) {
      // Do not retry a stale daily occurrence later in the evening. The
      // durable delivery ledger independently retries work already queued.
      automation.lastRunLocalDate = scheduledLocal.localDate;
      automation.nextRunAt = nextIndiaScheduleDate(automation.scheduleTime, new Date(scheduledAt.getTime() + 60_000));
      await automation.save();
    }
  }

  await createEligibleReviewReminders(now);
  const dueReminders = await NotificationReviewReminder.find({
    scheduledAt: { $lte: now },
    status: { $in: ["pending", "processing"] },
    $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }],
  }).limit(200);
  for (const reminder of dueReminders) {
    const claim = await NotificationReviewReminder.findOneAndUpdate(
      { _id: reminder._id, status: reminder.status, $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }] },
      { $set: { status: "processing", nextAttemptAt: new Date(Date.now() + 5 * 60_000) } },
      { new: true },
    );
    if (!claim) continue;
    try { await dispatchReviewReminder(claim); remindersProcessed += 1; }
    catch (error) {
      claim.status = "processing";
      claim.nextAttemptAt = new Date(Date.now() + 5 * 60_000);
      claim.lastError = error instanceof Error ? error.message.slice(0, 300) : "Review reminder failed";
      await claim.save();
    }
  }

  // All transient FCM failures are retried from the durable delivery ledger.
  const retryGroups = await NotificationDelivery.aggregate([
    { $match: { status: "pending", nextAttemptAt: { $lte: now } } },
    { $group: { _id: "$notificationMessage" } },
    { $limit: 100 },
  ]);
  for (const group of retryGroups) {
    const rows = await NotificationDelivery.find({ status: "pending", nextAttemptAt: { $lte: now }, notificationMessage: group._id }).select("dedupeKey").limit(2500).lean();
    if (rows.length) await sendPendingDeliveries(rows.map(row => row.dedupeKey));
  }

  // An automation's next daily run is scheduled immediately after its first
  // dispatch. Reconcile its durable delivery ledger independently so retries
  // can finish and history reaches a final state without resending the daily job.
  const retryableAutomationRuns = await NotificationAutomationRun.find({
    status: "retry",
    nextAttemptAt: { $lte: now },
  }).limit(100);
  for (const run of retryableAutomationRuns) {
    const counts = await summarizeSource("automation", String(run._id));
    run.deviceCount = counts.deviceCount;
    run.deliveredCount = counts.deliveredCount;
    run.failedCount = counts.failedCount;
    run.status = counts.pendingCount > 0 ? "retry" : counts.deliveredCount > 0 ? "sent" : "failed";
    run.nextAttemptAt = counts.pendingCount > 0 ? new Date(Date.now() + 60_000) : null;
    run.lastError = counts.pendingCount > 0 ? "Some messages are queued for retry" : "";
    await run.save();
    const automation = await NotificationAutomation.findById(run.automationId).select("title body type imageUrl").lean();
    if (automation) {
      await upsertHistory({
        sourceType: "automation", sourceId: String(run._id), outletId: String(run.outletId),
        title: automation.title, body: automation.body, category: automation.type, localDate: run.localDate,
        recipientCount: run.recipientCount, imageUrl: automation.imageUrl, counts,
      });
    }
  }

  return { campaignsProcessed, automationsProcessed, remindersProcessed, timezone: TIME_ZONE, localTime: `${local.localDate} ${local.localTime}` };
};

export const getNotificationOverview = async (outletIds: string[], includeGlobalHistory = false) => {
  const selectedOutletIds = [...new Set(outletIds.map(String).filter(Boolean))];
  if (!selectedOutletIds.length || selectedOutletIds.some(id => !validObjectId(id))) {
    throw new Error("A valid outlet scope is required for notification overview");
  }
  const selectedOutletObjectIds = selectedOutletIds.map(id => new mongoose.Types.ObjectId(id));
  const scope = { outletIds: { $in: selectedOutletObjectIds } };
  // A global campaign is counted in the global overview only. It must not be
  // repeated as a complete campaign total in every individual outlet view.
  const campaignMetricScope = includeGlobalHistory
    ? scope
    : { ...scope, allOutlets: { $ne: true } };
  const historyScope = includeGlobalHistory
    ? { $or: [{ outletId: { $in: selectedOutletObjectIds } }, { scope: "all_outlets", outletId: null }] }
    : { outletId: { $in: selectedOutletObjectIds } };

  // Overview customer/device metrics follow the same strict order-history
  // eligibility as campaign preview and dispatch. No global customer/device
  // counts are presented as outlet-scoped figures.
  const qualifyingCustomerIds = await Order.distinct("customerId", {
    ...notificationQualifyingOrderMatch,
    outletId: { $in: selectedOutletObjectIds },
  });
  const eligibleCustomers = await Customer.find({ active: true, _id: { $in: qualifyingCustomerIds } })
    .select("_id")
    .lean();
  const eligibleCustomerIds = eligibleCustomers.map(customer => customer._id);
  const [campaigns, scheduled, sent, automationCount, historyCount, devices, globalCampaigns] = await Promise.all([
    NotificationCampaign.countDocuments(campaignMetricScope),
    NotificationCampaign.countDocuments({ ...campaignMetricScope, status: "scheduled" }),
    NotificationCampaign.countDocuments({ ...campaignMetricScope, status: "sent" }),
    NotificationAutomation.countDocuments({ outletId: { $in: selectedOutletObjectIds }, enabled: true }),
    NotificationHistory.countDocuments(historyScope),
    CustomerDevice.find({ customerId: { $in: eligibleCustomerIds }, active: true, token: { $exists: true, $ne: "" } })
      .select("token")
      .lean(),
    includeGlobalHistory
      ? NotificationCampaign.find({ ...scope, allOutlets: true }).select("_id").lean()
      : Promise.resolve([]),
  ]);

  const globalCampaignIds = globalCampaigns.map(campaign => campaign._id);
  const deliveryScope: Record<string, unknown> = includeGlobalHistory && globalCampaignIds.length
    ? {
        $or: [
          { outletId: { $in: selectedOutletObjectIds } },
          { sourceType: "campaign", sourceId: { $in: globalCampaignIds }, outletId: null },
        ],
      }
    : { outletId: { $in: selectedOutletObjectIds } };
  const deliveryStatusRows = await NotificationDelivery.aggregate([
    { $match: deliveryScope },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  const deliveryCounts = new Map(deliveryStatusRows.map(row => [String(row._id), Number(row.count)]));
  const fcmAcceptedCount = (deliveryCounts.get("accepted") ?? 0) +
    (deliveryCounts.get("sent") ?? 0) + (deliveryCounts.get("device_delivered") ?? 0);
  const fcmFailureCount = deliveryCounts.get("failed") ?? 0;
  const uniqueTokens = new Set(devices.map(device => String(device.token ?? "").trim()).filter(Boolean));

  return {
    campaigns,
    scheduled,
    sent,
    enabledAutomations: automationCount,
    historyEntries: historyCount,
    activeCustomers: eligibleCustomers.length,
    activeDevices: devices.length,
    uniqueFcmRecipients: uniqueTokens.size,
    fcmAcceptedCount,
    fcmFailureCount,
  };
};

export const getHistory = async (outletIds: string[], limit = 100, includeGlobal = false) => NotificationHistory.find({
  $or: [
    { outletId: { $in: outletIds } },
    ...(includeGlobal ? [{ scope: "all_outlets", outletId: null }] : []),
  ],
}).sort({ sentAt: -1 }).limit(Math.min(Math.max(limit, 1), 250)).populate("outletId", "name code").lean();

export const getCampaigns = async (outletIds: string[], managerOutletId?: string) => NotificationCampaign.find(campaignOutletScopeFilter(outletIds, managerOutletId)).sort({ createdAt: -1 }).limit(200).populate("outletIds", "name code").lean();

export const getAutomations = async (outletIds: string[]) => NotificationAutomation.find({ outletId: { $in: outletIds } }).sort({ outletId: 1, type: 1 }).populate("outletId", "name code").lean();

export const getReviewSettings = async (outletIds: string[]) => NotificationReviewSettings.find({ outletId: { $in: outletIds } }).populate("outletId", "name code").lean();

export const getNotificationTemplates = () => [
  { id: "lunch", title: "Lunch Offer", body: "Make lunch more delicious with a special Pizza With Yaar deal today!", category: "offers_deals_flash_sales" },
  { id: "evening", title: "Evening Snack Deal", body: "Your evening cravings deserve something cheesy. Order now!", category: "offers_deals_flash_sales" },
  { id: "weekend", title: "Weekend Combo", body: "Make your weekend better with a Pizza With Yaar combo.", category: "offers_deals_flash_sales" },
  { id: "menu", title: "New Menu Launch", body: "Something delicious has joined our menu. Explore it now!", category: "menu_launch" },
  { id: "review", title: "Review Reminder", body: "Share your experience with Pizza With Yaar.", category: "other" },
];
