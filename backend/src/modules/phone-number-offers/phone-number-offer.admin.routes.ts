import { Router } from "express";
import { requireAdminAuth, requireAdminRole } from "../admin/adminAuth.middleware.js";
import {
  createAdminPhoneNumberOfferController,
  getAdminPhoneNumberOfferController,
  listAdminPhoneNumberOffersController,
  sendAdminPhoneNumberOfferPushController,
  toggleAdminPhoneNumberOfferController,
  updateAdminPhoneNumberOfferController,
} from "./phone-number-offer.controller.js";

const router = Router();
router.use(requireAdminAuth, requireAdminRole("owner"));
router.get("/", listAdminPhoneNumberOffersController);
router.get("/:id", getAdminPhoneNumberOfferController);
router.post("/", createAdminPhoneNumberOfferController);
router.patch("/:id", updateAdminPhoneNumberOfferController);
router.patch("/:id/status", toggleAdminPhoneNumberOfferController);
router.post("/:id/push", sendAdminPhoneNumberOfferPushController);
export default router;
