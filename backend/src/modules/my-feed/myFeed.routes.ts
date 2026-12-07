import { Router } from "express";

import {
  requireAdminAuth,
  requireAdminRole,
} from "../admin/adminAuth.middleware.js";
import { getMyFeedController } from "./myFeed.controller.js";

const router = Router();

router.get(
  "/my-feed",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  getMyFeedController,
);

export default router;
