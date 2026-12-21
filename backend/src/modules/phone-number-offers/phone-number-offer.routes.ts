import { Router } from "express";
import { requireCustomerAuth, requireCustomerDeviceIdentity } from "../customers/customerAuth.middleware.js";
import { previewPhoneNumberOfferController } from "./phone-number-offer.controller.js";

const router = Router();
router.post("/preview", requireCustomerAuth, requireCustomerDeviceIdentity, previewPhoneNumberOfferController);
export default router;
