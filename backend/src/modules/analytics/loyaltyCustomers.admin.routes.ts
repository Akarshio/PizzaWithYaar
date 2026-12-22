import { Router } from "express";
import { requireAdminAuth, requireAdminRole } from "../admin/adminAuth.middleware.js";
import { getLoyaltyCustomersController } from "./loyaltyCustomers.controller.js";

const router = Router();

router.get(
  "/loyalty-customers",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  getLoyaltyCustomersController,
);

export default router;
