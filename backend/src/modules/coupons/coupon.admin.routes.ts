import { Router } from "express";
import { requireAdminAuth } from "../admin/adminAuth.middleware.js";
import { requireAdminPermission } from "../admin/admin.permissions.js";
import {
  createAdminCustomerCouponController, deleteAdminCustomerCouponController, getAdminCustomerCouponController,
  getAdminCustomerCouponsController, toggleAdminCustomerCouponController, updateAdminCustomerCouponController,
} from "./coupon.admin.controller.js";

const router = Router();
router.use(requireAdminAuth);
router.get("/", requireAdminPermission("customer_coupons.read"), getAdminCustomerCouponsController);
router.get("/:id", requireAdminPermission("customer_coupons.read"), getAdminCustomerCouponController);
router.post("/", requireAdminPermission("customer_coupons.write"), createAdminCustomerCouponController);
router.patch("/:id", requireAdminPermission("customer_coupons.write"), updateAdminCustomerCouponController);
router.patch("/:id/status", requireAdminPermission("customer_coupons.toggle"), toggleAdminCustomerCouponController);
router.delete("/:id", requireAdminPermission("customer_coupons.delete"), deleteAdminCustomerCouponController);
export default router;
