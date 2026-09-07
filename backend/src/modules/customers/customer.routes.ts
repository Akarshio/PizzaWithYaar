import {
  Router,
} from "express";

import {
  getMeController,
  logoutController,
  refreshController,
  sendOtpController,
  updateMeController,
  verifyOtpController,
} from "./customer.controller.js";

import {
  requireCustomerAuth,
} from "./customerAuth.middleware.js";
import {
  createCustomerOtpRateLimiter,
} from "../../middleware/rateLimit.middleware.js";


const router =
  Router();


router.post(
  "/auth/send-otp",
  createCustomerOtpRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 3,
    phoneWindowMs: 10 * 60 * 1000,
    phoneMax: 3,
    message:
      "Too many OTP requests. Please try again later.",
  }),
  sendOtpController,
);

router.post(
  "/auth/verify-otp",
  createCustomerOtpRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 10,
    phoneWindowMs: 10 * 60 * 1000,
    phoneMax: 10,
    message:
      "Too many OTP verification attempts. Please try again later.",
  }),
  verifyOtpController,
);

router.post(
  "/auth/refresh",
  refreshController,
);

router.post(
  "/auth/logout",
  logoutController,
);


router.get(
  "/me",
  requireCustomerAuth,
  getMeController,
);


router.patch(
  "/me",
  requireCustomerAuth,
  updateMeController,
);


export default router;