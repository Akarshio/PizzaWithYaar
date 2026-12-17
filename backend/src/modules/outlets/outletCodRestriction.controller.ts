import type { Response } from "express";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import {
  createOutletCodRestriction,
  deactivateOutletCodRestriction,
  listOutletCodRestrictions,
  OutletCodRestrictionError,
  updateOutletCodRestriction,
} from "./outletCodRestriction.service.js";

const getRequiredRouteParam = (
  value: string | string[] | undefined,
  label: string,
): string => {
  const normalized = Array.isArray(value)
    ? value.length === 1
      ? value[0]
      : undefined
    : value;

  if (typeof normalized !== "string" || !normalized.trim()) {
    throw new OutletCodRestrictionError(`Invalid ${label}`, 400, "INVALID_ID");
  }

  return normalized.trim();
};

const sendControllerError = (res: Response, error: unknown, fallback: string) => {
  if (error instanceof OutletCodRestrictionError) {
    res.status(error.statusCode).json({
      success: false,
      code: error.code,
      message: error.message,
    });
    return;
  }

  console.error(fallback, error);
  res.status(500).json({
    success: false,
    message: error instanceof Error ? error.message : fallback,
  });
};

export const listOutletCodRestrictionsController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const outletId = typeof req.query.outletId === "string"
      ? req.query.outletId.trim()
      : undefined;
    const data = await listOutletCodRestrictions(outletId || undefined);
    res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    sendControllerError(res, error, "Failed to list outlet COD restrictions");
  }
};

export const createOutletCodRestrictionController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const adminId = req.admin?.id;
    if (!adminId) {
      res.status(401).json({ success: false, message: "Admin authentication required" });
      return;
    }

    const data = await createOutletCodRestriction(
      getRequiredRouteParam(req.params.outletId, "outlet ID"),
      req.body ?? {},
      adminId,
    );
    res.status(201).json({ success: true, data });
  } catch (error) {
    sendControllerError(res, error, "Failed to create outlet COD restriction");
  }
};

export const updateOutletCodRestrictionController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const adminId = req.admin?.id;
    if (!adminId) {
      res.status(401).json({ success: false, message: "Admin authentication required" });
      return;
    }

    const data = await updateOutletCodRestriction(
      getRequiredRouteParam(req.params.outletId, "outlet ID"),
      getRequiredRouteParam(req.params.restrictionId, "restriction ID"),
      req.body ?? {},
      adminId,
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    sendControllerError(res, error, "Failed to update outlet COD restriction");
  }
};

export const deactivateOutletCodRestrictionController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const adminId = req.admin?.id;
    if (!adminId) {
      res.status(401).json({ success: false, message: "Admin authentication required" });
      return;
    }

    const data = await deactivateOutletCodRestriction(
      getRequiredRouteParam(req.params.outletId, "outlet ID"),
      getRequiredRouteParam(req.params.restrictionId, "restriction ID"),
      adminId,
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    sendControllerError(res, error, "Failed to deactivate outlet COD restriction");
  }
};
