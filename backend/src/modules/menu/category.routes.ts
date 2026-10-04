import { Router } from "express";
import { requireAdminAuth, requireAdminRole } from "../admin/adminAuth.middleware.js";
import { createAdminCategoryController, getAdminCategoriesController } from "./category.controller.js";

const router = Router();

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
