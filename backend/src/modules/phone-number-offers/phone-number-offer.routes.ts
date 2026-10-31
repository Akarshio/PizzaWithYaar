import { Router } from "express";
import { requireCustomerAuth } from "../customers/customerAuth.middleware.js";
import { previewPhoneNumberOfferController } from "./phone-number-offer.controller.js";

const router = Router();
router.post("/preview", requireCustomerAuth, previewPhoneNumberOfferController);
export default router;
