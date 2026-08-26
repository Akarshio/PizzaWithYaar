import { Router } from "express";

import {
  registerDeviceController,
  unregisterDeviceController,
} from "./device.controller.js";

import {
  requireCounterAuth,
} from "../counter/counterAuth.middleware.js";

import {
  testFcmController,
} from "./device.controller.js";

const router =
  Router();

router.post(
  "/register",
  requireCounterAuth,
  registerDeviceController,
);

router.post(
  "/unregister",
  requireCounterAuth,
  unregisterDeviceController,
);

router.post(
  "/test-fcm",
  requireCounterAuth,
  testFcmController,
);

export default router;