import { Router } from "express";
import { requireAdminAuth, requireAdminRole } from "../admin/adminAuth.middleware.js";
import {
  createManualPushBannerUploadController,
  previewManualPushAudienceController,
  sendManualPushController,
  verifyManualPushBannerController,
} from "./manual-push.admin.controller.js";

const router = Router();
router.use(requireAdminAuth, requireAdminRole("owner"));

router.post("/preview", previewManualPushAudienceController);
router.post("/banner/upload-url", createManualPushBannerUploadController);
router.post("/banner/verify", verifyManualPushBannerController);
router.post("/send", sendManualPushController);

export default router;
