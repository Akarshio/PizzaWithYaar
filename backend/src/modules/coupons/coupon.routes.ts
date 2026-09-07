import { Router } from "express";

import { requireCustomerAuth } from "../customers/customerAuth.middleware.js";
import {
  getAvailableCouponsController,
  getHomeCouponsController,
  validateCouponController,
} from "./coupon.controller.js";

const router = Router();

router.get(
  "/",
  requireCustomerAuth,
  getAvailableCouponsController,
);
router.get(
  "/home",
  requireCustomerAuth,
  getHomeCouponsController,
);


router.post(
  "/validate",
  requireCustomerAuth,
  validateCouponController,
);

export default router;

