import {
  Router,
} from "express";


import {
  requireAdminAuth,
  requireAdminRole,
} from "../admin/adminAuth.middleware.js";

import {
  getAuditLogsController,
} from "../audit/audit.controller.js";


const router =
  Router();


// ============================================================
// GET AUDIT LOGS
// OWNER ONLY
// ============================================================

router.get(
  "/",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  getAuditLogsController
);


export default router;