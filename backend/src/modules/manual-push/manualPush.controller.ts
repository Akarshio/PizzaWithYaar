import type { Response } from "express";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import {
  buildPushBannerAssetKey,
  createPushBannerUploadUrl,
  assertPushBannerAssetExists,
} from "../app-config/r2.service.js";
import { previewManualPushAudience, sendManualPush } from "./manualPush.service.js";
import {
  createPushSchedule,
  deletePushSchedule,
  listPushSchedules,
  setPushScheduleEnabled,
  updatePushSchedule,
  type PushScheduleInput,
} from "./pushSchedule.service.js";
import { validateExternalRedirectUrl } from "./pushUrl.js";

const sendError = (res: Response, error: unknown) => {
  const message = error instanceof Error ? error.message : "Request failed";
  const status = /not authorized|insufficient permissions|unauthorized/i.test(message)
    ? 403
    : /not found/i.test(message)
      ? 404
      : 400;
  res.status(status).json({ success: false, message });
};

const getAdmin = (req: AuthenticatedAdminRequest) => {
  if (!req.admin) throw new Error("Admin authentication required");
  return req.admin;
};

export const previewManualPushController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const data = await previewManualPushAudience(getAdmin(req), req.body);
    res.status(200).json({ success: true, data });
  } catch (error) {
    sendError(res, error);
  }
};

export const sendManualPushController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const data = await sendManualPush(getAdmin(req), req.body);
    res.status(200).json({ success: true, data });
  } catch (error) {
    sendError(res, error);
  }
};

export const createPushBannerUploadUrlController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const admin = getAdmin(req);
    const assetKey = buildPushBannerAssetKey(admin.id);
    const uploadUrl = await createPushBannerUploadUrl(assetKey);
    res.status(200).json({
      success: true,
      data: { assetKey, uploadUrl },
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const confirmPushBannerUploadController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    getAdmin(req);
    const assetKey = String(req.body?.assetKey ?? "").trim();
    const metadata = await assertPushBannerAssetExists(assetKey);
    res.status(200).json({
      success: true,
      data: {
        assetKey,
        imageUrl: metadata.publicUrl,
        contentType: metadata.contentType,
        size: metadata.size,
      },
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const validateRedirectUrlController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    getAdmin(req);
    const redirectUrl = validateExternalRedirectUrl(req.body?.redirectUrl);
    res.status(200).json({ success: true, data: { redirectUrl } });
  } catch (error) {
    sendError(res, error);
  }
};

export const listPushSchedulesController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const data = await listPushSchedules(getAdmin(req));
    res.status(200).json({ success: true, data });
  } catch (error) {
    sendError(res, error);
  }
};

export const createPushScheduleController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const data = await createPushSchedule(getAdmin(req), req.body as PushScheduleInput);
    res.status(201).json({ success: true, data });
  } catch (error) {
    sendError(res, error);
  }
};

export const updatePushScheduleController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const scheduleId = String(req.params.id ?? "").trim();
    if (!scheduleId) throw new Error("Schedule ID is required");
    const data = await updatePushSchedule(getAdmin(req), scheduleId, req.body as PushScheduleInput);
    res.status(200).json({ success: true, data });
  } catch (error) {
    sendError(res, error);
  }
};

export const togglePushScheduleController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const scheduleId = String(req.params.id ?? "").trim();
    if (!scheduleId) throw new Error("Schedule ID is required");
    if (typeof req.body?.enabled !== "boolean") throw new Error("Enabled must be true or false");
    const data = await setPushScheduleEnabled(getAdmin(req), scheduleId, req.body.enabled);
    res.status(200).json({ success: true, data });
  } catch (error) {
    sendError(res, error);
  }
};

export const deletePushScheduleController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const scheduleId = String(req.params.id ?? "").trim();
    if (!scheduleId) throw new Error("Schedule ID is required");
    await deletePushSchedule(getAdmin(req), scheduleId);
    res.status(200).json({ success: true });
  } catch (error) {
    sendError(res, error);
  }
};
