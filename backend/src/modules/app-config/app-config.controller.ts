import type { Request, Response } from "express";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import {
  createFestivalCampaign,
  deleteFestivalCampaign,
  getAppConfig,
  getFestivalCampaigns,
  updateFestivalCampaign,
} from "./app-config.service.js";
import { assertFestivalAssetExists, buildFestivalAssetKey, createFestivalUploadUrl, publicUrlForKey } from "./r2.service.js";

export const getPublicAppConfig = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  try {
    res.json({
      success: true,
      data: await getAppConfig(),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to load app configuration",
    });
  }
};

export const getAdminFestivalCampaigns = async (
  _req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    res.json({
      success: true,
      data: await getFestivalCampaigns(),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to load festival campaigns",
    });
  }
};

export const createAdminFestivalCampaign = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const campaign = await createFestivalCampaign(req.body ?? {});
    res.status(201).json({ success: true, data: campaign });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to create festival campaign",
    });
  }
};

export const updateAdminFestivalCampaign = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = String(req.params.id ?? "").trim();
    if (!id) {
      res.status(400).json({ success: false, message: "Festival ID is required" });
      return;
    }

    const campaign = await updateFestivalCampaign(id, req.body ?? {});
    res.json({ success: true, data: campaign });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to update festival campaign",
    });
  }
};

export const deleteAdminFestivalCampaign = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = String(req.params.id ?? "").trim();
    if (!id) {
      res.status(400).json({ success: false, message: "Festival ID is required" });
      return;
    }

    await deleteFestivalCampaign(id);
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to delete festival campaign",
    });
  }
};


export const createFestivalBannerUpload = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const festivalId = String(req.params.id ?? "").trim().toLowerCase();
    const contentType = String(req.body?.contentType ?? "image/webp").trim().toLowerCase();
    const allowed = new Set(["image/webp", "image/png", "image/jpeg"]);
    if (!festivalId) {
      res.status(400).json({ success: false, message: "Festival ID is required" });
      return;
    }
    if (!allowed.has(contentType)) {
      res.status(400).json({ success: false, message: "Only WEBP, PNG or JPEG banners are supported" });
      return;
    }
    const extension = contentType === "image/png" ? "png" : contentType === "image/jpeg" ? "jpg" : "webp";
    const assetKey = buildFestivalAssetKey(festivalId, extension);
    const uploadUrl = await createFestivalUploadUrl(assetKey, contentType);
    res.json({ success: true, data: { assetKey, uploadUrl, publicUrl: publicUrlForKey(assetKey), contentType } });
  } catch (error) {
    res.status(500).json({ success: false, message: error instanceof Error ? error.message : "Failed to create banner upload URL" });
  }
};

export const commitFestivalBannerUpload = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const festivalId = String(req.params.id ?? "").trim().toLowerCase();
    const assetKey = String(req.body?.assetKey ?? "").trim();
    if (!festivalId || !assetKey) {
      res.status(400).json({ success: false, message: "Festival ID and asset key are required" });
      return;
    }
    const prefix = `webp/festivals/${festivalId}/`;
    if (!assetKey.startsWith(prefix)) {
      res.status(400).json({ success: false, message: "Invalid festival asset key" });
      return;
    }
    await assertFestivalAssetExists(assetKey);
    const campaign = await updateFestivalCampaign(festivalId, {
      assetKey,
      imageUrl: publicUrlForKey(assetKey),
    });
    res.json({ success: true, data: campaign });
  } catch (error) {
    res.status(400).json({ success: false, message: error instanceof Error ? error.message : "Failed to save festival banner" });
  }
};
