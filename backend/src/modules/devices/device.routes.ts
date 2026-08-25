import { Router } from "express";

import {
  registerDeviceController,
  unregisterDeviceController,
} from "./device.controller.js";

import {
  requireCounterAuth,
} from "../counter/counterAuth.middleware.js";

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

export default router;