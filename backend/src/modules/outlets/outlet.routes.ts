import {
  Router,
} from "express";

import {
  createOutletController,
  getAllOutletsController,
  updateOutletDeliveryStatusController,
  updateOutletDeliveryScheduleController,
  updateOutletStatusController,
} from "./outlet.controller.js";

import {
  requireAdminAuth,
  requireAdminRole,
} from "../admin/adminAuth.middleware.js";


const router =
  Router();


// ============================================================
// ALL OUTLET MANAGEMENT
// OWNER ONLY
// ============================================================

router.use(
  requireAdminAuth
);

router.use(
  requireAdminRole(
    "owner"
  )
);


// ============================================================
// CREATE
// ============================================================

router.post(
  "/",
  createOutletController
);


// ============================================================
// LIST
// ============================================================

router.get(
  "/",
  getAllOutletsController
);


// ============================================================
// ACTIVE / INACTIVE
// ============================================================

router.patch(
  "/:id/status",
  updateOutletStatusController
);


// ============================================================
// DELIVERY ON / OFF
// ============================================================

router.patch(
  "/:id/delivery-status",
  updateOutletDeliveryStatusController
);

router.patch(
  "/:id/delivery-schedule",
  updateOutletDeliveryScheduleController,
);


export default router;