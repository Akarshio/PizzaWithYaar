import { Router } from "express";

import {
  createAgentSessionController,
  testAgentController,
  getCurrentPaymentController,
} from "./agent.controller.js";

import {
  requireCounterAuth,
} from "../modules/counter/counterAuth.middleware.js";


const router =
  Router();


// ============================================================
// COUNTER AUTHENTICATION
//
// Every agent endpoint requires an authenticated
// counter-user session.
// ============================================================

router.use(
  requireCounterAuth
);


// ============================================================
// CREATE AGENT SESSION
// ============================================================

router.post(
  "/session",
  createAgentSessionController
);


// ============================================================
// TEST AGENT
// Development / staging only
// ============================================================

if (
  process.env.NODE_ENV !==
  "production"
) {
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