import { Router } from "express";
import { requireAdminAuth, requireAdminRole } from "../admin/adminAuth.middleware.js";
import {
  audiencePreviewController,
  automationListController,
  cancelCampaignController,
  campaignListController,
  cleanupNotificationAssetController,
  commitNotificationAssetController,
  createCampaignController,
  createNotificationAssetUploadController,
  notificationHistoryController,
  notificationOverviewController,
  notificationTemplatesController,
  reviewSettingsListController,
  runNotificationSchedulerController,
  saveAutomationController,
  saveReviewSettingsController,
  sendCampaignController,
  updateCampaignController,
} from "./notification.controller.js";

const adminRouter = Router();
adminRouter.use(requireAdminAuth, requireAdminRole("owner", "manager"));
adminRouter.get("/overview", notificationOverviewController);
adminRouter.get("/campaigns", campaignListController);
adminRouter.post("/campaigns", createCampaignController);
adminRouter.patch("/campaigns/:id", updateCampaignController);
adminRouter.post("/campaigns/:id/send", sendCampaignController);
adminRouter.post("/campaigns/:id/cancel", cancelCampaignController);
adminRouter.post("/audience/preview", audiencePreviewController);
adminRouter.get("/automations", automationListController);
adminRouter.put("/automations/:type", (req, _res, next) => {
  req.body = { ...(req.body ?? {}), type: req.params.type };
  next();
}, saveAutomationController);
adminRouter.get("/review-settings", reviewSettingsListController);
adminRouter.put("/review-settings", saveReviewSettingsController);
adminRouter.get("/history", notificationHistoryController);
adminRouter.get("/templates", notificationTemplatesController);
adminRouter.post("/assets/upload-url", createNotificationAssetUploadController);
adminRouter.post("/assets/commit", commitNotificationAssetController);
adminRouter.post("/assets/cleanup", cleanupNotificationAssetController);

export const notificationAdminRoutes = adminRouter;

const schedulerRouter = Router();
schedulerRouter.post("/scheduler/run", runNotificationSchedulerController);
export const notificationSchedulerRoutes = schedulerRouter;
