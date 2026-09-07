import { Router } from "express";
import { requireCustomerAuth } from "../customers/customerAuth.middleware.js";
import { getCustomerHomeOffersForYouController } from "./customerHome.controller.js";

const router = Router();

router.get(
  "/offers-for-you",
  requireCustomerAuth,
  getCustomerHomeOffersForYouController,
);

export default router;
