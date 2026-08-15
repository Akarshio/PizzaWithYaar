import { Router } from "express";
import {
  getAddOns,
  getAddOnPriceController,
} from "./addon.controller.js";

const router = Router();

router.get("/", getAddOns);
router.get("/price", getAddOnPriceController);

export default router;