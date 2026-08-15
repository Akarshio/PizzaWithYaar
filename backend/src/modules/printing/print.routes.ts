import { Router } from "express";
import { printReceiptController } from "./print.controller.js";

const router = Router();

router.get(
  "/receipt/:orderId",
  printReceiptController
);

export default router;