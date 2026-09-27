import type { NextFunction, Response } from "express";
import type { AuthenticatedAdminRequest } from "./adminAuth.middleware.js";
import type { AdminRole } from "./adminUser.model.js";

export type AdminPermission =
  | "customer_coupons.read"
  | "customer_coupons.write"
  | "customer_coupons.toggle"
  | "customer_coupons.delete"
  | "customer_coupons.push"
  | "festivals.read"
  | "festivals.write"
  | "festivals.delete"
  | "animated_hero.read"
  | "animated_hero.write"
  | "animated_hero.delete"
  | "featured_collections.read"
  | "featured_collections.write"
  | "featured_collections.delete";

const MANAGER_PERMISSIONS: ReadonlySet<AdminPermission> = new Set([
  "customer_coupons.read",
  "customer_coupons.toggle",
  "festivals.read",
]);

export const hasAdminPermission = (
  role: AdminRole,
  permission: AdminPermission,
): boolean => role === "owner" || MANAGER_PERMISSIONS.has(permission);

export const requireAdminPermission =
  (permission: AdminPermission) =>
  (
    req: AuthenticatedAdminRequest,
    res: Response,
    next: NextFunction,
  ): void => {
    if (!req.admin) {
      res.status(401).json({
        success: false,
        message: "Admin authentication required",
      });
      return;
    }

    if (!hasAdminPermission(req.admin.role, permission)) {
      res.status(403).json({
        success: false,
        message: "Insufficient permissions",
      });
      return;
    }

    next();
  };
