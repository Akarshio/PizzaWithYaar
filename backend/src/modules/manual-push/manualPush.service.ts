import mongoose from "mongoose";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import {
  assertPushBannerAssetExists,
} from "../app-config/r2.service.js";
import {
  normalizeAudience,
  resolvePushTarget,
  type PushTargetInput,
} from "./pushAudience.service.js";
import { sendImmediatePushToDevices } from "./pushDelivery.service.js";
import { validateExternalRedirectUrl } from "./pushUrl.js";

export interface ManualPushInput extends PushTargetInput {
  title: string;
  message: string;
  imageAssetKey?: string | null;
  redirectUrl?: string | null;
}

const normalizeContent = (input: ManualPushInput) => {
  const title = String(input.title ?? "").trim();
  const body = String(input.message ?? "").trim();
  if (!title || title.length > 80) throw new Error("Notification title is required and must be 80 characters or fewer");
  if (!body || body.length > 240) throw new Error("Notification message is required and must be 240 characters or fewer");
  return { title, body, redirectUrl: validateExternalRedirectUrl(input.redirectUrl) };
};

export const previewManualPushAudience = async (
  admin: NonNullable<AuthenticatedAdminRequest["admin"]>,
  input: PushTargetInput,
) => {
  const resolved = await resolvePushTarget(admin, {
    ...input,
    audience: normalizeAudience(input.audience),
  });
  return {
    eligibleCustomers: resolved.customerIds.length,
    activeDevices: resolved.devices.length,
    uniqueTokens: new Set(resolved.devices.map((device) => device.token)).size,
    targetScope: resolved.targetScope,
    outletIds: resolved.outletIds.map(String),
    audience: normalizeAudience(input.audience),
  };
};

export const sendManualPush = async (
  admin: NonNullable<AuthenticatedAdminRequest["admin"]>,
  input: ManualPushInput,
) => {
  const content = normalizeContent(input);
  const resolved = await resolvePushTarget(admin, {
    targetScope: input.targetScope,
    outletId: input.outletId,
    audience: normalizeAudience(input.audience),
  });

  let imageUrl: string | null = null;
  const imageAssetKey = String(input.imageAssetKey ?? "").trim();
  if (imageAssetKey) {
    const metadata = await assertPushBannerAssetExists(imageAssetKey);
    imageUrl = metadata.publicUrl;
  }

  const result = await sendImmediatePushToDevices(
    resolved.devices.map((device) => ({ _id: device._id, token: device.token })),
    {
      title: content.title,
      body: content.body,
      imageUrl,
      redirectUrl: content.redirectUrl,
      type: "CUSTOM_PUSH",
    },
  );

  return {
    ...result,
    targetedCustomers: resolved.customerIds.length,
    activeDevices: resolved.devices.length,
    uniqueTokens: result.targeted,
    outletScope: resolved.targetScope,
  };
};

export const getValidatedPushImage = async (imageAssetKey?: string | null) => {
  const key = String(imageAssetKey ?? "").trim();
  if (!key) return { imageAssetKey: null, imageUrl: null };
  const metadata = await assertPushBannerAssetExists(key);
  return { imageAssetKey: key, imageUrl: metadata.publicUrl };
};

export const parseObjectId = (value: unknown, label: string) => {
  const text = String(value ?? "").trim();
  if (!mongoose.isValidObjectId(text)) throw new Error(`Invalid ${label}`);
  return new mongoose.Types.ObjectId(text);
};
