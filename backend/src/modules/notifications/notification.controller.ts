import crypto from "node:crypto";
import type { Response } from "express";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import {
  cancelCampaign,
  createCampaign,
  getAdminOutletScope,
  getAutomations,
  getCampaigns,
  getHistory,
  getNotificationOverview,
  getNotificationTemplates,
  getReviewSettings,
  previewCampaignAudience,
  saveAutomation,
  saveReviewSettings,
  sendCampaignNow,
  updateCampaign,
  validateOutletSelection,
} from "./notification.service.js";
import { createNotificationUpload, verifyNotificationAsset } from "./notification.storage.js";
import { NotificationCampaign } from "./notificationCampaign.model.js";
import { NotificationAutomation } from "./notificationAutomation.model.js";
import { NotificationHistory } from "./notificationHistory.model.js";
import { NotificationDelivery } from "./notificationDelivery.model.js";

const getAdmin = (req: AuthenticatedAdminRequest) => {
  if (!req.admin) throw new Error("Admin authentication required");
  return req.admin;
};

const getScope = async (req: AuthenticatedAdminRequest) => {
  const admin = getAdmin(req);
  return getAdminOutletScope(admin.role, admin.outletId, String(req.query.outletId ?? "") || undefined);
};

const respondError = (res: Response, error: unknown, status = 400) => {
  res.status(status).json({ success: false, message: error instanceof Error ? error.message : "Notification request failed" });
};

export const notificationOverviewController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const admin = getAdmin(req);
    const includeGlobalHistory = admin.role === "owner" && (!req.query.outletId || String(req.query.outletId) === "all");
    res.json({ success: true, data: await getNotificationOverview(await getScope(req), includeGlobalHistory) });
  } catch (error) { respondError(res, error, 403); }
};

export const campaignListController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const admin = getAdmin(req);
    const managerOutletId = admin.role === "manager" ? admin.outletId ?? undefined : undefined;
    res.json({ success: true, data: await getCampaigns(await getScope(req), managerOutletId) });
  } catch (error) { respondError(res, error, 403); }
};

export const createCampaignController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const admin = getAdmin(req);
    const outletIds = await validateOutletSelection(
      admin.role,
      admin.outletId,
      Array.isArray(req.body?.outletIds) ? req.body.outletIds.map(String) : [],
      Boolean(req.body?.allOutlets),
    );
    const mode = req.body?.mode === "scheduled" ? "scheduled" : "draft";
    const campaign = await createCampaign(req.body ?? {}, admin.id, outletIds, mode);
    res.status(201).json({ success: true, data: campaign });
  } catch (error) { respondError(res, error); }
};

export const updateCampaignController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const admin = getAdmin(req);
    // Owners may move a draft/scheduled campaign between outlets; authorization
    // is checked against the existing campaign's scope and the new scope is
    // independently validated. Managers remain pinned to their assigned outlet.
    const allowedOutletIds = admin.role === "owner"
      ? await getAdminOutletScope("owner", admin.outletId, "all")
      : await getScope(req);
    const changesOutletScope = Array.isArray(req.body?.outletIds) || req.body?.allOutlets !== undefined;
    const nextOutletIds = changesOutletScope
      ? await validateOutletSelection(
          admin.role,
          admin.outletId,
          Array.isArray(req.body?.outletIds) ? req.body.outletIds.map(String) : [],
          Boolean(req.body?.allOutlets),
        )
      : undefined;
    const managerOutletId = admin.role === "manager" ? admin.outletId ?? undefined : undefined;
    const campaign = await updateCampaign(String(req.params.id), req.body ?? {}, admin.id, allowedOutletIds, nextOutletIds, managerOutletId);
    res.json({ success: true, data: campaign });
  } catch (error) { respondError(res, error); }
};

export const sendCampaignController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const admin = getAdmin(req);
    const managerOutletId = admin.role === "manager" ? admin.outletId ?? undefined : undefined;
    res.json({ success: true, data: await sendCampaignNow(String(req.params.id), await getScope(req), managerOutletId) });
  } catch (error) { respondError(res, error); }
};

export const cancelCampaignController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const admin = getAdmin(req);
    const managerOutletId = admin.role === "manager" ? admin.outletId ?? undefined : undefined;
    res.json({ success: true, data: await cancelCampaign(String(req.params.id), await getScope(req), managerOutletId) });
  } catch (error) { respondError(res, error); }
};

export const audiencePreviewController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const admin = getAdmin(req);
    const outletIds = await validateOutletSelection(
      admin.role,
      admin.outletId,
      Array.isArray(req.body?.outletIds) ? req.body.outletIds.map(String) : [],
      Boolean(req.body?.allOutlets),
    );
    const allOutlets = Boolean(req.body?.allOutlets);
    const result = await previewCampaignAudience(req.body?.audience ?? { type: "existing_customers" }, outletIds, allOutlets);
    res.json({ success: true, data: {
      audienceSize: result.audienceSize,
      eligibleCustomerCount: result.audienceSize,
      activeDeviceCount: result.activeDeviceCount,
      uniqueRecipientCount: result.uniqueRecipientCount,
      excludedCustomerCount: result.excludedCustomerCount,
      excludedDeviceCount: result.excludedDeviceCount,
      selectedOutletIds: outletIds,
      scope: allOutlets ? "all_outlets" : "specific_outlet",
      audience: req.body?.audience ?? { type: "existing_customers" },
    } });
  } catch (error) { respondError(res, error); }
};

export const automationListController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try { res.json({ success: true, data: await getAutomations(await getScope(req)) }); }
  catch (error) { respondError(res, error, 403); }
};

export const saveAutomationController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const admin = getAdmin(req);
    const outletIds = await validateOutletSelection(admin.role, admin.outletId, req.body?.outletId ? [String(req.body.outletId)] : [], false);
    res.json({ success: true, data: await saveAutomation(req.body ?? {}, outletIds[0], admin.id) });
  } catch (error) { respondError(res, error); }
};

export const reviewSettingsListController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try { res.json({ success: true, data: await getReviewSettings(await getScope(req)) }); }
  catch (error) { respondError(res, error, 403); }
};

export const saveReviewSettingsController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const admin = getAdmin(req);
    const outletIds = await validateOutletSelection(admin.role, admin.outletId, req.body?.outletId ? [String(req.body.outletId)] : [], false);
    res.json({ success: true, data: await saveReviewSettings(req.body ?? {}, outletIds[0], admin.id) });
  } catch (error) { respondError(res, error); }
};

export const notificationHistoryController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const admin = getAdmin(req);
    const includeGlobal = admin.role === "owner" && (!req.query.outletId || String(req.query.outletId) === "all");
    res.json({ success: true, data: await getHistory(await getScope(req), Number(req.query.limit ?? 100), includeGlobal) });
  }
  catch (error) { respondError(res, error, 403); }
};

export const notificationTemplatesController = async (_req: AuthenticatedAdminRequest, res: Response) => {
  res.json({ success: true, data: getNotificationTemplates() });
};

export const createNotificationAssetUploadController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const hash = String(req.body?.sha256 ?? "").trim().toLowerCase();
    const width = Number(req.body?.width);
    const height = Number(req.body?.height);
    const size = Number(req.body?.size);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || Math.max(width, height) > 1600) {
      res.status(400).json({ success: false, message: "Image dimensions must be at most 1600 px on the longest edge" });
      return;
    }
    if (!Number.isFinite(size) || size <= 0 || size > 350_000) {
      res.status(400).json({ success: false, message: "Optimized WebP must be at most 350 KB" });
      return;
    }
    res.json({ success: true, data: await createNotificationUpload(hash) });
  } catch (error) { respondError(res, error, 503); }
};

export const commitNotificationAssetController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const assetKey = String(req.body?.assetKey ?? "").trim();
    const sha256 = String(req.body?.sha256 ?? "").trim().toLowerCase();
    const metadata = await verifyNotificationAsset(assetKey, sha256);
    res.json({
      success: true,
      data: {
        assetKey,
        imageUrl: `${(process.env.R2_PUBLIC_BASE_URL?.trim() || "https://assets.pizzawithyaar.com").replace(/\/$/, "")}/${assetKey}`,
        size: metadata.size,
        contentType: metadata.contentType,
      },
    });
  } catch (error) { respondError(res, error, 503); }
};

export const cleanupNotificationAssetController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    // The asset is retained while referenced by a campaign/automation/history record.
    const key = String(req.body?.assetKey ?? "").trim();
    if (!key.startsWith("webp/notifications/") || !/^[a-f0-9]{64}\.webp$/.test(key.split("/").pop() ?? "")) {
      res.status(400).json({ success: false, message: "Invalid notification asset key" });
      return;
    }
    const imageUrlPattern = new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
    const [campaign, automation, history, delivery] = await Promise.all([
      NotificationCampaign.exists({ imageAssetKey: key }),
      NotificationAutomation.exists({ imageAssetKey: key }),
      NotificationHistory.exists({ imageUrl: imageUrlPattern }),
      NotificationDelivery.exists({ "notificationMessage.imageUrl": imageUrlPattern, status: { $in: ["pending", "sending"] } }),
    ]);
    if (campaign || automation || history || delivery) {
      res.json({ success: true, data: { deleted: false, retained: true } });
      return;
    }
    // DeleteObject is deliberately performed only for an unreferenced content-addressed object.
    const { deleteNotificationAsset } = await import("./notification.storage.js");
    await deleteNotificationAsset(key);
    res.json({ success: true, data: { deleted: true, retained: false } });
  } catch (error) { respondError(res, error, 503); }
};

export const runNotificationSchedulerController = async (req: any, res: Response) => {
  const configured = String(process.env.NOTIFICATION_SCHEDULER_SECRET ?? "").trim();
  if (!configured) {
    res.status(503).json({ success: false, message: "Notification scheduler secret is not configured" });
    return;
  }
  const supplied = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "").trim();
  const a = Buffer.from(configured);
  const b = Buffer.from(supplied);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ success: false, message: "Unauthorized scheduler request" });
    return;
  }
  try {
    const { runNotificationScheduler } = await import("./notification.service.js");
    res.json({ success: true, data: await runNotificationScheduler() });
  } catch (error) { respondError(res, error, 500); }
};
