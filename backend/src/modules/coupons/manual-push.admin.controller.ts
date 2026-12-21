import type { Response } from "express";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import {
  assertManualPushBannerAsset,
  buildManualPushBannerAssetKey,
  createManualPushBannerUploadUrl,
  publicUrlForKey,
} from "../app-config/r2.service.js";
import {
  previewManualPushAudience,
  sendManualPush,
  type ManualPushAudience,
  type ManualPushAudienceInput,
} from "./manual-push.service.js";

const ALLOWED_AUDIENCES = new Set<ManualPushAudience>([
  "all_outlet_customers",
  "first_time_buyers",
  "repeat_customers",
  "frequent_customers",
  "high_value_customers",
  "recent_customers",
  "lapsed_customers",
]);

const readAudienceInput = (body: any): ManualPushAudienceInput => {
  if (typeof body?.allOutlets !== "boolean") {
    throw new Error("Choose Specific Outlet or All Outlets");
  }

  const audience = String(body?.audience ?? "") as ManualPushAudience;
  if (!ALLOWED_AUDIENCES.has(audience)) {
    throw new Error("Select a valid purchase-based customer audience");
  }

  if (!body.allOutlets && typeof body.outletId !== "string") {
    throw new Error("Select an outlet");
  }

  return {
    allOutlets: body.allOutlets === true,
    outletId: typeof body.outletId === "string" ? body.outletId : undefined,
    audience,
    recentDays: body.recentDays,
    lapsedDays: body.lapsedDays,
  };
};

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

export const previewManualPushAudienceController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
) => {
  try {
    const input = readAudienceInput(req.body);
    const data = await previewManualPushAudience(input);
    res.status(200).json({ success: true, data });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: errorMessage(error, "Failed to preview customer audience"),
    });
  }
};

export const createManualPushBannerUploadController = async (
  _req: AuthenticatedAdminRequest,
  res: Response,
) => {
  try {
    const assetKey = buildManualPushBannerAssetKey();
    const uploadUrl = await createManualPushBannerUploadUrl(assetKey);
    res.status(200).json({
      success: true,
      data: {
        assetKey,
        uploadUrl,
        contentType: "image/webp",
        maxBytes: 500 * 1024,
      },
    });
  } catch (error) {
    console.error("Manual push banner upload URL error:", error);
    res.status(503).json({
      success: false,
      message: errorMessage(error, "Banner upload is currently unavailable"),
    });
  }
};

export const verifyManualPushBannerController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
) => {
  try {
    const assetKey = String(req.body?.assetKey ?? "").trim();
    if (!assetKey) throw new Error("Banner asset is required");

    const asset = await assertManualPushBannerAsset(assetKey);
    res.status(200).json({
      success: true,
      data: {
        assetKey,
        url: publicUrlForKey(assetKey),
        size: asset.size,
        contentType: asset.contentType,
      },
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: errorMessage(error, "Failed to verify push banner"),
    });
  }
};

export const sendManualPushController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
) => {
  try {
    const audienceInput = readAudienceInput(req.body);
    const title = String(req.body?.title ?? "").trim();
    const body = String(req.body?.body ?? "").trim();

    if (!title || title.length > 80) {
      throw new Error("Notification title is required and must be at most 80 characters");
    }
    if (!body || body.length > 240) {
      throw new Error("Notification message is required and must be at most 240 characters");
    }

    const data = await sendManualPush({
      ...audienceInput,
      title,
      body,
      bannerAssetKey: req.body?.bannerAssetKey
        ? String(req.body.bannerAssetKey)
        : undefined,
    });

    res.status(200).json({ success: true, data });
  } catch (error) {
    console.error("Manual customer push error:", error);
    res.status(400).json({
      success: false,
      message: errorMessage(error, "Failed to send customer push"),
    });
  }
};
