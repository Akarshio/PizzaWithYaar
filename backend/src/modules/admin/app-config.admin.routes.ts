import { Router } from "express";
import {
  createAdminFestivalCampaign,
  deleteAdminFestivalCampaign,
  getAdminFestivalCampaigns,
  updateAdminFestivalCampaign,
  createFestivalBannerUpload,
  commitFestivalBannerUpload,
} from "../app-config/app-config.controller.js";
import { requireAdminAuth } from "./adminAuth.middleware.js";
import { requireAdminPermission } from "./admin.permissions.js";

const router = Router();

router.use(requireAdminAuth);

router.get("/festivals", requireAdminPermission("festivals.read"), getAdminFestivalCampaigns);
router.post("/festivals", requireAdminPermission("festivals.write"), createAdminFestivalCampaign);
router.patch("/festivals/:id", requireAdminPermission("festivals.write"), updateAdminFestivalCampaign);
router.delete("/festivals/:id", requireAdminPermission("festivals.delete"), deleteAdminFestivalCampaign);
router.post("/festivals/:id/banner/presign", requireAdminPermission("festivals.write"), createFestivalBannerUpload);
router.post("/festivals/:id/banner/commit", requireAdminPermission("festivals.write"), commitFestivalBannerUpload);

export default router;
