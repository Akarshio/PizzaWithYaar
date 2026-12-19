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
  deleteMyAccountController,
  registerCustomerDeviceIdentityController,
} from "./customer.controller.js";

import {
  requireCustomerAuth,
} from "./customerAuth.middleware.js";
import {
  createCustomerOtpPhoneRateLimiter,
} from "../../middleware/rateLimit.middleware.js";
import {
  registerCustomerDeviceController,
  unregisterCustomerDeviceController,
} from "./customerDevice.controller.js";
import {
  getCustomerCodAvailabilityController,
} from "./customerCodAvailability.controller.js";


const router =
  Router();


router.post(
  "/auth/send-otp",
  createCustomerOtpPhoneRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 3,
    phoneWindowMs: 10 * 60 * 1000,
    phoneMax: 3,
    message:
      "Too many OTP requests for this phone number. Please try again later.",
  }),
  sendOtpController,
);

router.post(
  "/auth/verify-otp",
  createCustomerOtpPhoneRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 10,
    phoneWindowMs: 10 * 60 * 1000,
    phoneMax: 10,
    message:
      "Too many OTP verification attempts for this phone number. Please try again later.",
  }),
  verifyOtpController,
);

router.post(
  "/auth/refresh",
  refreshController,
);

router.post(
  "/auth/device-identity",
  requireCustomerAuth,
  registerCustomerDeviceIdentityController,
);

router.post(
  "/auth/logout",
  logoutController,
);


router.get(
  "/cod-availability/:outletId",
  requireCustomerAuth,
  getCustomerCodAvailabilityController,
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

router.delete(
  "/me",
  requireCustomerAuth,
  deleteMyAccountController,
);

router.post(
  "/devices/register",
  requireCustomerAuth,
  registerCustomerDeviceController,
);

router.post(
  "/devices/unregister",
  requireCustomerAuth,
  unregisterCustomerDeviceController,
);


export default router;