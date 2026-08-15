import { Router } from "express";

import {
  createAgentSessionController,
  testAgentController,
  getCurrentPaymentController,
} from "./agent.controller.js";

const router = Router();


// ============================================================
// CREATE AGENT SESSION
// ============================================================

router.post(
  "/session",
  createAgentSessionController
);


// ============================================================
// TEST AGENT
// Development only
// ============================================================

if (process.env.NODE_ENV !== "production") {
  router.post(
    "/test",
    testAgentController
  );
}


// ============================================================
// GET CURRENT PAYMENT
// ============================================================

router.get(
  "/session/:sessionId/payment",
  getCurrentPaymentController
);


export default router;