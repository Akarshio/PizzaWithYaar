import { Router } from "express";

import {
  counterLoginController,
  counterLogoutController,
  getCounterMeController,
} from "./counterAuth.controller.js";

import {
  requireCounterAuth,
} from "./counterAuth.middleware.js";

const router = Router();

router.post(
  "/login",
  counterLoginController
);

router.post(
  "/logout",
  requireCounterAuth,
  counterLogoutController
);

router.get(
  "/me",
  requireCounterAuth,
  getCounterMeController
);

export default router;
