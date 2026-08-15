import { Router } from "express";

import {
  createPaymentController,
  getPaymentController,
  markPaymentFailedController,
  markPaymentPaidController,
} from "./payment.controller.js";

import { requireCounter } from "../../middleware/counterMiddleware.js";

const router = Router();

router.post("/", createPaymentController);

router.get("/order/:orderId", getPaymentController);

router.patch(
  "/:id/paid",
  requireCounter,
  markPaymentPaidController
);

router.patch(
  "/:id/failed",
  requireCounter,
  markPaymentFailedController
);



export default router;