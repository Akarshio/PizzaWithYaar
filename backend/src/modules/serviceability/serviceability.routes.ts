import {
  Router,
} from "express";

import {
  requireCustomerAuth,
} from "../customers/customerAuth.middleware.js";

import {
  checkAddressServiceabilityController,
  checkServiceabilityController,
} from "./serviceability.controller.js";

const router =
  Router();

router.post(
  "/check",
  checkServiceabilityController,
);

router.post(
  "/address/:id",
  requireCustomerAuth,
  checkAddressServiceabilityController,
);

export default router;