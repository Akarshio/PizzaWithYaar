import { Router } from "express";
import { requireAdminAuth, requireAdminRole } from "../admin/adminAuth.middleware.js";
import { getOffersAnalyticsReportController } from "./offersAnalytics.controller.js";

const router = Router();

router.get(
  "/offers",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  getOffersAnalyticsReportController,
);

export default router;
