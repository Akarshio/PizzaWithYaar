import { Router } from "express";
import { requireAdminAuth, requireAdminRole } from "../admin/adminAuth.middleware.js";
import {
  createAdminCategoryController,
  getAdminCategoriesController,
  getCustomerMenuCategoriesController,
} from "./category.controller.js";

const router = Router();

// Public customer category metadata. The outlet is validated and scoped in the
// service, matching the existing public customer Menu endpoint's contract.
router.get("/customer", getCustomerMenuCategoriesController);

router.get(
  "/",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  getAdminCategoriesController,
);

router.post(
  "/",
  requireAdminAuth,
  requireAdminRole("owner"),
  createAdminCategoryController,
);

export default router;
