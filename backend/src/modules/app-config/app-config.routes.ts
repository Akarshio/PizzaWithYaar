import { Router } from "express";
import { getPublicAppConfig } from "./app-config.controller.js";

const router = Router();

router.get("/", getPublicAppConfig);

export default router;
