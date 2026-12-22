import { Router } from "express";
import { verifyInternalTaskOidc } from "./cloudTasks.service.js";
import { dispatchInternalAlertController, sweepInternalAlertsController } from "./internalAlert.controller.js";

const router = Router();
router.use(verifyInternalTaskOidc);
router.post("/dispatch", dispatchInternalAlertController);
router.post("/sweep", sweepInternalAlertsController);
export default router;
