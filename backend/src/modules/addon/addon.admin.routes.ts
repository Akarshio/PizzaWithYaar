import { Router } from "express";

import {
  requireAdminAuth,
  requireAdminRole,
} from "../admin//adminAuth.middleware.js";

import {
  createAdminAddOnController,
  getAdminAddOnsController,
  toggleAdminAddOnController,
  updateAdminAddOnController,
} from "./addon.admin.controller.js";

const router = Router();

// ============================================================
// ADMIN ADD-ON MANAGEMENT
// ============================================================

router.get(
  "/",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  getAdminAddOnsController,
);

router.post(
  "/",
  requireAdminAuth,
  requireAdminRole("owner"),
  createAdminAddOnController,
);

router.patch(
  "/:id",
  requireAdminAuth,
  requireAdminRole("owner"),
  updateAdminAddOnController,
);

router.patch(
  "/:id/status",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  toggleAdminAddOnController,
);





export default router;
