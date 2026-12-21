import { Router } from "express";
import { requireAdminAuth, requireAdminRole } from "../admin/adminAuth.middleware.js";
import {
  confirmPushBannerUploadController,
  createPushBannerUploadUrlController,
  createPushScheduleController,
  deletePushScheduleController,
  listPushSchedulesController,
  previewManualPushController,
  sendManualPushController,
  togglePushScheduleController,
  updatePushScheduleController,
  validateRedirectUrlController,
} from "./manualPush.controller.js";

const router = Router();
const authorize = [requireAdminAuth, requireAdminRole("owner", "manager")];

router.post("/preview", ...authorize, previewManualPushController);
router.post("/send", ...authorize, sendManualPushController);
router.post("/banner/upload-url", ...authorize, createPushBannerUploadUrlController);
router.post("/banner/confirm", ...authorize, confirmPushBannerUploadController);
router.post("/redirect/validate", ...authorize, validateRedirectUrlController);

router.get("/schedules", ...authorize, listPushSchedulesController);
router.post("/schedules", ...authorize, createPushScheduleController);
router.put("/schedules/:id", ...authorize, updatePushScheduleController);
router.patch("/schedules/:id/enabled", ...authorize, togglePushScheduleController);
router.delete("/schedules/:id", ...authorize, deletePushScheduleController);

export default router;
