import {
  Router,
} from "express";

import {
  requireAdminAuth,
  requireAdminRole,
} from "../admin/adminAuth.middleware.js";

import {
  registerDeviceController,
  unregisterDeviceController,
  testFcmController,
  testAlertController,
} from "./device.controller.js";


const router =
  Router();


// ============================================================
// RESTAURANT DEVICE AUTH
//
// Restaurant App sends:
// x-admin-session
//
// Allowed:
// owner
// manager
// ============================================================

router.use(
  requireAdminAuth,
);

router.use(
  requireAdminRole(
    "owner",
    "manager",
  ),
);


// ============================================================
// REGISTER
// ============================================================

router.post(
  "/register",
  registerDeviceController,
);


// ============================================================
// UNREGISTER
// ============================================================

router.post(
  "/unregister",
  unregisterDeviceController,
);


// ============================================================
// TEST FCM
// ============================================================
//
// Development/testing only.
// ============================================================

router.post("/test-alert", testAlertController);

router.post(
  "/test-fcm",
  testFcmController,
);


export default router;