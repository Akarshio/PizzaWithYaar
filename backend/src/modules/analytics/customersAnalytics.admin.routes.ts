import { Router } from "express";
import { requireAdminAuth, requireAdminRole } from "../admin/adminAuth.middleware.js";
import { getCustomersAnalyticsReportController } from "./customersAnalytics.controller.js";

const router = Router();

router.get(
  "/customers",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  getCustomersAnalyticsReportController,
);

export default router;
