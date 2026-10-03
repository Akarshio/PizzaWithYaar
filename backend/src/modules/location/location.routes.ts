import { Router } from "express";

import { requireCustomerAuth } from "../customers/customerAuth.middleware.js";
import { createRateLimiter } from "../../middleware/rateLimit.middleware.js";
import {
  autocompleteController,
  defaultBrowseOutletController,
  confirmLocationController,
  placeDetailsController,
  resolveCurrentLocationController,
  reverseGeocodeController,
  serviceabilityController,
  takeawayAvailabilityController,
  takeawayOutletsController,
} from "./location.controller.js";

const router = Router();

// Read-only discovery/bootstrap endpoints are public so guests can determine
// where they are, search places, and check delivery availability before login.
const publicLocationRateLimiter =
  createRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    keyGenerator: (req) =>
      `${req.ip ?? req.socket.remoteAddress ?? "unknown"}:${req.path}`,
    message:
      "Too many location requests. Please try again later.",
  });

router.post(
  "/resolve",
  publicLocationRateLimiter,
  resolveCurrentLocationController,
);
router.get(
  "/default-browse-outlet",
  publicLocationRateLimiter,
  defaultBrowseOutletController,
);
router.post(
  "/autocomplete",
  publicLocationRateLimiter,
  autocompleteController,
);
router.get(
  "/places/:placeId",
  publicLocationRateLimiter,
  placeDetailsController,
);
router.get(
  "/reverse-geocode",
  publicLocationRateLimiter,
  reverseGeocodeController,
);
router.get(
  "/serviceability",
  publicLocationRateLimiter,
  serviceabilityController,
);
router.get(
  "/takeaway",
  publicLocationRateLimiter,
  takeawayAvailabilityController,
);
router.get(
  "/takeaway-outlets",
  publicLocationRateLimiter,
  takeawayOutletsController,
);

// Account-bound address confirmation remains authenticated.
router.post("/confirm", requireCustomerAuth, confirmLocationController);

export default router;
