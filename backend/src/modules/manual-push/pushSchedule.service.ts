import mongoose from "mongoose";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import { PushDailySchedule, type IPushDailySchedule, type IPushAudienceConfig, type PushOutletTarget } from "./pushSchedule.model.js";
import { PushScheduleRun } from "./pushScheduleRun.model.js";
import {
  normalizeAudience,
  resolveAuthorizedOutletScope,
} from "./pushAudience.service.js";
import { getValidatedPushImage, parseObjectId } from "./manualPush.service.js";
import { validateExternalRedirectUrl } from "./pushUrl.js";
import { getNextKolkataOccurrence } from "./pushTime.js";

export interface PushScheduleInput {
  name: string;
  targetScope: PushOutletTarget;
  outletId?: string | null;
  audience: IPushAudienceConfig;
  sendTime: string;
  title: string;
  message: string;
  imageAssetKey?: string | null;
  imageUrl?: string | null;
  redirectUrl?: string | null;
  enabled?: boolean;
}

const normalizeScheduleInput = (input: PushScheduleInput) => {
  const name = String(input.name ?? "").trim();
  const title = String(input.title ?? "").trim();
  const message = String(input.message ?? "").trim();
  const sendTime = String(input.sendTime ?? "").trim();
  if (!name || name.length > 80) throw new Error("Schedule name is required and must be 80 characters or fewer");
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(sendTime)) throw new Error("Send time must use 24-hour HH:mm format");
  if (!title || title.length > 80) throw new Error("Notification title is required and must be 80 characters or fewer");
  if (!message || message.length > 240) throw new Error("Notification message is required and must be 240 characters or fewer");
  return {
    name,
    title,
    message,
    sendTime,
    audience: normalizeAudience(input.audience),
    redirectUrl: validateExternalRedirectUrl(input.redirectUrl),
    enabled: input.enabled !== false,
  };
};

const assertScheduleAccess = async (
  admin: NonNullable<AuthenticatedAdminRequest["admin"]>,
  schedule: IPushDailySchedule,
): Promise<void> => {
  if (admin.role === "owner") return;
  if (admin.role !== "manager" || !admin.outletId || schedule.targetScope !== "specific_outlet" ||
      String(schedule.outletId ?? "") !== admin.outletId) {
    throw new Error("You are not authorized to manage this schedule");
  }
};

export const listPushSchedules = async (
  admin: NonNullable<AuthenticatedAdminRequest["admin"]>,
) => {
  const filter = admin.role === "manager"
    ? { targetScope: "specific_outlet", outletId: parseObjectId(admin.outletId, "assigned outlet ID") }
    : {};
  return PushDailySchedule.find(filter).sort({ enabled: -1, nextRunAt: 1, createdAt: -1 }).lean();
};

export const createPushSchedule = async (
  admin: NonNullable<AuthenticatedAdminRequest["admin"]>,
  input: PushScheduleInput,
) => {
  const normalized = normalizeScheduleInput(input);
  const scope = await resolveAuthorizedOutletScope(admin, input.targetScope, input.outletId);
  const image = await getValidatedPushImage(input.imageAssetKey);
  const now = new Date();
  const schedule = await PushDailySchedule.create({
    ...normalized,
    targetScope: scope.targetScope,
    outletId: scope.outletId,
    audience: normalized.audience,
    timezone: "Asia/Kolkata",
    nextRunAt: getNextKolkataOccurrence(normalized.sendTime, now),
    imageAssetKey: image.imageAssetKey,
    imageUrl: image.imageUrl,
    redirectUrl: normalized.redirectUrl,
    enabled: normalized.enabled,
    createdBy: parseObjectId(admin.id, "admin ID"),
    updatedBy: parseObjectId(admin.id, "admin ID"),
  });
  return schedule.toObject();
};

export const updatePushSchedule = async (
  admin: NonNullable<AuthenticatedAdminRequest["admin"]>,
  id: string,
  input: PushScheduleInput,
) => {
  if (!mongoose.isValidObjectId(id)) throw new Error("Invalid schedule ID");
  const schedule = await PushDailySchedule.findById(id);
  if (!schedule) throw new Error("Push schedule not found");
  await assertScheduleAccess(admin, schedule);

  const normalized = normalizeScheduleInput(input);
  const scope = await resolveAuthorizedOutletScope(admin, input.targetScope, input.outletId);
  const image = await getValidatedPushImage(input.imageAssetKey);
  const now = new Date();

  schedule.name = normalized.name;
  schedule.targetScope = scope.targetScope;
  schedule.outletId = scope.outletId;
  schedule.audience = normalized.audience;
  schedule.sendTime = normalized.sendTime;
  schedule.timezone = "Asia/Kolkata";
  schedule.nextRunAt = getNextKolkataOccurrence(normalized.sendTime, now);
  schedule.title = normalized.title;
  schedule.message = normalized.message;
  schedule.imageAssetKey = image.imageAssetKey;
  schedule.imageUrl = image.imageUrl;
  schedule.redirectUrl = normalized.redirectUrl;
  schedule.enabled = normalized.enabled;
  schedule.updatedBy = parseObjectId(admin.id, "admin ID");
  await schedule.save();
  return schedule.toObject();
};

export const setPushScheduleEnabled = async (
  admin: NonNullable<AuthenticatedAdminRequest["admin"]>,
  id: string,
  enabled: boolean,
) => {
  if (!mongoose.isValidObjectId(id)) throw new Error("Invalid schedule ID");
  const schedule = await PushDailySchedule.findById(id);
  if (!schedule) throw new Error("Push schedule not found");
  await assertScheduleAccess(admin, schedule);
  schedule.enabled = enabled;
  if (enabled) schedule.nextRunAt = getNextKolkataOccurrence(schedule.sendTime, new Date());
  schedule.updatedBy = parseObjectId(admin.id, "admin ID");
  await schedule.save();
  return schedule.toObject();
};

export const deletePushSchedule = async (
  admin: NonNullable<AuthenticatedAdminRequest["admin"]>,
  id: string,
): Promise<void> => {
  if (!mongoose.isValidObjectId(id)) throw new Error("Invalid schedule ID");
  const schedule = await PushDailySchedule.findById(id);
  if (!schedule) throw new Error("Push schedule not found");
  await assertScheduleAccess(admin, schedule);
  // Disable before deletion so a concurrent worker revalidation cannot start a new run.
  schedule.enabled = false;
  await schedule.save();
  await PushDailySchedule.deleteOne({ _id: schedule._id, enabled: false });
  await PushScheduleRun.updateMany(
    { scheduleId: schedule._id, status: { $in: ["pending", "retry"] } },
    { $set: { status: "skipped", error: "Schedule was deleted before execution.", completedAt: new Date() } },
  );
};

export const toScheduleDto = (schedule: IPushDailySchedule | Record<string, unknown>) => {
  const raw = "toObject" in schedule && typeof schedule.toObject === "function"
    ? schedule.toObject()
    : schedule;
  return {
    ...raw,
    _id: String((raw as Record<string, unknown>)._id ?? ""),
    outletId: (raw as Record<string, unknown>).outletId ? String((raw as Record<string, unknown>).outletId) : null,
    createdBy: (raw as Record<string, unknown>).createdBy ? String((raw as Record<string, unknown>).createdBy) : null,
    updatedBy: (raw as Record<string, unknown>).updatedBy ? String((raw as Record<string, unknown>).updatedBy) : null,
  };
};
