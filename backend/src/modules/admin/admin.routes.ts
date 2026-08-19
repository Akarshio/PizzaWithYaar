import { Router } from "express";

import {
  adminLoginController,
  createAdminUserController,
  getAdminUsersController,
  updateAdminStatusController,
  updateAdminRoleController,
  getSalesReportController,
  adminLogoutController,
  changeAdminPasswordController,
} from "./admin.controller.js";

import {
  getAuditLogsController,
} from "../audit/audit.controller.js";

import {
  requireAdminAuth,
  requireAdminRole,
} from "./adminAuth.middleware.js";

import {
  changeCounterPasswordController,
} from "../counter/counterAuth.controller.js";




const router =
  Router();


// ============================================================
// LOGIN
// PUBLIC
// ============================================================

router.post(
  "/login",
  adminLoginController
);

router.post(
  "/logout",
  adminLogoutController
);

router.patch(
  "/users/:id/password",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  changeAdminPasswordController
);


// ============================================================
// ADMIN USER MANAGEMENT
// OWNER ONLY
// ============================================================

router.get(
  "/users",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  getAdminUsersController
);


router.post(
  "/users",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  createAdminUserController
);


router.patch(
  "/users/:id/status",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  updateAdminStatusController
);


router.patch(
  "/users/:id/role",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  updateAdminRoleController
);


// ============================================================
// SALES
// OWNER ONLY
// ============================================================

router.get(
  "/sales",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  getSalesReportController
);


// ============================================================
// AUDIT LOGS
// OWNER ONLY
// ============================================================

router.get(
  "/audit",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  getAuditLogsController
);

router.patch(
  "/counters/:id/password",
  requireAdminAuth,
  requireAdminRole("owner"),
  changeCounterPasswordController
);





export default router;