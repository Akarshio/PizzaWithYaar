import { Types } from "mongoose";
import { Outlet } from "./outlet.model.js";
import OutletCodRestriction from "./outletCodRestriction.model.js";

export type OutletCodRestrictionStatus =
  | "scheduled"
  | "active"
  | "expired"
  | "manually_deactivated";

export class OutletCodUnavailableError extends Error {
  readonly code = "OUTLET_COD_TEMPORARILY_UNAVAILABLE";
  readonly statusCode = 409;

  constructor() {
    super("Cash on Delivery is temporarily unavailable at this outlet. Please use UPI.");
    this.name = "OutletCodUnavailableError";
  }
}

export class OutletCodRestrictionError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = "OUTLET_COD_RESTRICTION_ERROR") {
    super(message);
    this.name = "OutletCodRestrictionError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const asObjectId = (value: string, label: string): Types.ObjectId => {
  if (!Types.ObjectId.isValid(value)) {
    throw new OutletCodRestrictionError(`Invalid ${label}`, 400, "INVALID_ID");
  }
  return new Types.ObjectId(value);
};

const parseDateTime = (value: unknown, label: string): Date => {
  if (typeof value !== "string" || !value.trim()) {
    throw new OutletCodRestrictionError(`${label} is required`);
  }

  const raw = value.trim();
  const hasExplicitZone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(raw);
  const localDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(raw);

  // Datetime-local values without an offset are interpreted in India Standard
  // Time. The Admin UI normally sends an explicit UTC ISO value.
  if (!hasExplicitZone && !localDateTime) {
    throw new OutletCodRestrictionError(
      `${label} must be an ISO datetime or an India-local date/time`,
    );
  }

  const normalized = hasExplicitZone
    ? raw
    : `${raw.length === 16 ? `${raw}:00` : raw}+05:30`;
  const parsed = new Date(normalized);

  if (!Number.isFinite(parsed.getTime())) {
    throw new OutletCodRestrictionError(`${label} is invalid`);
  }

  return parsed;
};

const parseScheduleInput = (input: {
  startAt?: unknown;
  endAt?: unknown;
  reason?: unknown;
}) => {
  const startAt = parseDateTime(input.startAt, "Start date and time");
  const endAt = parseDateTime(input.endAt, "End date and time");

  if (endAt.getTime() <= startAt.getTime()) {
    throw new OutletCodRestrictionError("End date and time must be later than start date and time");
  }

  if (input.reason !== undefined && typeof input.reason !== "string") {
    throw new OutletCodRestrictionError("Reason must be text");
  }

  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length > 500) {
    throw new OutletCodRestrictionError("Reason cannot exceed 500 characters");
  }

  return { startAt, endAt, reason };
};

const overlaps = (
  existing: any,
  startAt: Date,
  endAt: Date,
  excludedScheduleId?: string,
): boolean => {
  if (!existing?.enabled) return false;
  if (excludedScheduleId && String(existing._id) === excludedScheduleId) return false;

  const existingStart = new Date(existing.startAt).getTime();
  const existingEnd = new Date(existing.endAt).getTime();
  return existingStart < endAt.getTime() && existingEnd > startAt.getTime();
};

const assertNoScheduleConflict = (
  schedules: any[],
  startAt: Date,
  endAt: Date,
  excludedScheduleId?: string,
) => {
  const conflict = schedules.some((schedule) =>
    overlaps(schedule, startAt, endAt, excludedScheduleId),
  );

  if (conflict) {
    throw new OutletCodRestrictionError(
      "This outlet already has an enabled COD restriction overlapping the selected time range",
      409,
      "OUTLET_COD_SCHEDULE_CONFLICT",
    );
  }
};

const ensureOutletExists = async (outletId: Types.ObjectId) => {
  const outlet = await Outlet.findById(outletId).select("_id name code active").lean();
  if (!outlet) {
    throw new OutletCodRestrictionError("Outlet not found", 404, "OUTLET_NOT_FOUND");
  }
  return outlet;
};

const getStatus = (schedule: any, now = new Date()): OutletCodRestrictionStatus => {
  if (!schedule.enabled || schedule.manuallyDeactivatedAt) {
    return "manually_deactivated";
  }

  const startAt = new Date(schedule.startAt).getTime();
  const endAt = new Date(schedule.endAt).getTime();
  const current = now.getTime();

  if (current < startAt) return "scheduled";
  if (current < endAt) return "active";
  return "expired";
};

const toRestrictionRecord = (
  outletId: string,
  outlet: any,
  schedule: any,
) => ({
  id: String(schedule._id),
  outletId,
  outletName: outlet?.name ?? "Unknown outlet",
  outletCode: outlet?.code ?? "",
  outletActive: outlet?.active ?? false,
  enabled: Boolean(schedule.enabled),
  status: getStatus(schedule),
  startAt: new Date(schedule.startAt).toISOString(),
  endAt: new Date(schedule.endAt).toISOString(),
  reason: schedule.reason ?? "",
  createdBy: schedule.createdBy ? String(schedule.createdBy) : null,
  updatedBy: schedule.updatedBy ? String(schedule.updatedBy) : null,
  manuallyDeactivatedAt: schedule.manuallyDeactivatedAt
    ? new Date(schedule.manuallyDeactivatedAt).toISOString()
    : null,
  manuallyDeactivatedBy: schedule.manuallyDeactivatedBy
    ? String(schedule.manuallyDeactivatedBy)
    : null,
  createdAt: schedule.createdAt ? new Date(schedule.createdAt).toISOString() : null,
  updatedAt: schedule.updatedAt ? new Date(schedule.updatedAt).toISOString() : null,
});

const handleConcurrentWrite = (error: any): never => {
  if (error?.code === 11000 || error?.name === "VersionError") {
    throw new OutletCodRestrictionError(
      "Another restriction update was saved for this outlet. Refresh and try again.",
      409,
      "OUTLET_COD_CONCURRENT_UPDATE",
    );
  }
  throw error;
};

export const isOutletCodRestricted = async (
  outletId: string,
  at = new Date(),
): Promise<boolean> => {
  if (!Types.ObjectId.isValid(outletId)) {
    throw new OutletCodRestrictionError("Invalid outlet ID", 400, "INVALID_ID");
  }

  const restriction = await OutletCodRestriction.findOne({
    outletId: new Types.ObjectId(outletId),
    schedules: {
      $elemMatch: {
        enabled: true,
        startAt: { $lte: at },
        endAt: { $gt: at },
      },
    },
  }).select("_id").lean();

  return Boolean(restriction);
};

export const getOutletCodAvailability = async (outletId: string) => {
  const id = asObjectId(outletId, "outlet ID");
  await ensureOutletExists(id);
  const restricted = await isOutletCodRestricted(String(id));
  return {
    outletId: String(id),
    outletCodAvailable: !restricted,
    restrictionCode: restricted ? "OUTLET_COD_TEMPORARILY_UNAVAILABLE" : null,
  };
};

export const listOutletCodRestrictions = async (outletId?: string) => {
  const filter: Record<string, unknown> = {};
  if (outletId) {
    filter.outletId = asObjectId(outletId, "outlet ID");
  }

  const documents = await OutletCodRestriction.find(filter).lean();
  if (documents.length === 0) return [];

  const outletIds = documents.map((document: any) => document.outletId);
  const outlets = await Outlet.find({ _id: { $in: outletIds } })
    .select("name code active")
    .lean();
  const outletById = new Map(outlets.map((outlet: any) => [String(outlet._id), outlet]));

  return documents
    .flatMap((document: any) => {
      const id = String(document.outletId);
      const outlet = outletById.get(id);
      return (document.schedules ?? []).map((schedule: any) =>
        toRestrictionRecord(id, outlet, schedule),
      );
    })
    .sort((a: any, b: any) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime());
};

export const createOutletCodRestriction = async (
  outletId: string,
  input: { startAt?: unknown; endAt?: unknown; reason?: unknown },
  adminId: string,
) => {
  const id = asObjectId(outletId, "outlet ID");
  const actorId = asObjectId(adminId, "admin ID");
  const outlet = await ensureOutletExists(id);
  const scheduleInput = parseScheduleInput(input);
  let document = await OutletCodRestriction.findOne({ outletId: id });

  try {
    if (document) {
      assertNoScheduleConflict(
        document.schedules as any[],
        scheduleInput.startAt,
        scheduleInput.endAt,
      );
      (document.schedules as any).push({
        ...scheduleInput,
        enabled: true,
        createdBy: actorId,
        updatedBy: actorId,
        manuallyDeactivatedAt: null,
        manuallyDeactivatedBy: null,
      });
      document.updatedBy = actorId;
      await document.save();
      const schedule = (document.schedules as any[])[document.schedules.length - 1];
      return toRestrictionRecord(String(id), outlet, schedule);
    }

    document = new OutletCodRestriction({
      outletId: id,
      schedules: [{
        ...scheduleInput,
        enabled: true,
        createdBy: actorId,
        updatedBy: actorId,
        manuallyDeactivatedAt: null,
        manuallyDeactivatedBy: null,
      }],
      createdBy: actorId,
      updatedBy: actorId,
    });
    await document.save();
    const schedule = (document.schedules as any[])[0];
    return toRestrictionRecord(String(id), outlet, schedule);
  } catch (error) {
    return handleConcurrentWrite(error);
  }
};

export const updateOutletCodRestriction = async (
  outletId: string,
  restrictionId: string,
  input: { startAt?: unknown; endAt?: unknown; reason?: unknown },
  adminId: string,
) => {
  const id = asObjectId(outletId, "outlet ID");
  const scheduleId = asObjectId(restrictionId, "restriction ID");
  const actorId = asObjectId(adminId, "admin ID");
  const outlet = await ensureOutletExists(id);
  const scheduleInput = parseScheduleInput(input);
  const document = await OutletCodRestriction.findOne({ outletId: id });

  if (!document) {
    throw new OutletCodRestrictionError("COD restriction not found", 404, "RESTRICTION_NOT_FOUND");
  }

  const schedule = (document.schedules as any).id(scheduleId);
  if (!schedule) {
    throw new OutletCodRestrictionError("COD restriction not found", 404, "RESTRICTION_NOT_FOUND");
  }

  assertNoScheduleConflict(
    document.schedules as any[],
    scheduleInput.startAt,
    scheduleInput.endAt,
    String(scheduleId),
  );

  schedule.startAt = scheduleInput.startAt;
  schedule.endAt = scheduleInput.endAt;
  schedule.reason = scheduleInput.reason;
  schedule.enabled = true;
  schedule.updatedBy = actorId;
  schedule.updatedAt = new Date();
  schedule.manuallyDeactivatedAt = null;
  schedule.manuallyDeactivatedBy = null;
  document.updatedBy = actorId;

  try {
    await document.save();
  } catch (error) {
    return handleConcurrentWrite(error);
  }

  return toRestrictionRecord(String(id), outlet, schedule);
};

export const deactivateOutletCodRestriction = async (
  outletId: string,
  restrictionId: string,
  adminId: string,
) => {
  const id = asObjectId(outletId, "outlet ID");
  const scheduleId = asObjectId(restrictionId, "restriction ID");
  const actorId = asObjectId(adminId, "admin ID");
  const outlet = await ensureOutletExists(id);
  const document = await OutletCodRestriction.findOne({ outletId: id });

  if (!document) {
    throw new OutletCodRestrictionError("COD restriction not found", 404, "RESTRICTION_NOT_FOUND");
  }

  const schedule = (document.schedules as any).id(scheduleId);
  if (!schedule) {
    throw new OutletCodRestrictionError("COD restriction not found", 404, "RESTRICTION_NOT_FOUND");
  }

  schedule.enabled = false;
  schedule.manuallyDeactivatedAt = new Date();
  schedule.manuallyDeactivatedBy = actorId;
  schedule.updatedBy = actorId;
  schedule.updatedAt = new Date();
  document.updatedBy = actorId;

  try {
    await document.save();
  } catch (error) {
    return handleConcurrentWrite(error);
  }

  return toRestrictionRecord(String(id), outlet, schedule);
};

export const assertOutletCodAvailable = async (outletId: string): Promise<void> => {
  if (await isOutletCodRestricted(outletId)) {
    throw new OutletCodUnavailableError();
  }
};
