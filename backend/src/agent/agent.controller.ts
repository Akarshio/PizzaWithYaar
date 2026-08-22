import {
  Request,
  Response,
} from "express";

import type {
  AuthenticatedCounterRequest,
} from "../modules/counter/counterAuth.middleware.js";

import {
  generateAgentResponse,
} from "./agent.service.js";

import {
  getSessionById,
  createSession,
} from "./agentSession.service.js";

import {
  getPaymentByOrder,
} from "../modules/payments/payment.service.js";

import {
  generateUpiQr,
} from "../modules/payments/qr.service.js";


// ============================================================
// AGENT MESSAGE
// ============================================================

export const testAgentController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response
  ): Promise<void> => {
    try {
      const {
        sessionId,
        message,
      } = req.body ?? {};

      // --------------------------------------------------------
      // VALIDATE SESSION ID
      // --------------------------------------------------------

      if (
        typeof sessionId !== "string" ||
        !sessionId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "sessionId is required",
        });

        return;
      }

      // --------------------------------------------------------
      // VALIDATE MESSAGE
      // --------------------------------------------------------

      if (
        typeof message !== "string" ||
        !message.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "message is required",
        });

        return;
      }

      // --------------------------------------------------------
      // GET AGENT SESSION
      // --------------------------------------------------------

      const session =
        await getSessionById(
          sessionId.trim()
        );

      // --------------------------------------------------------
      // VERIFY SESSION BELONGS TO
      // AUTHENTICATED COUNTER OUTLET
      // --------------------------------------------------------

      const outletId =
        req.counter?.outletId;

      if (
        !outletId ||
        session.outletId.toString() !==
          outletId
      ) {
        res.status(403).json({
          success: false,
          message:
            "Session does not belong to the authenticated outlet",
        });

        return;
      }

      // --------------------------------------------------------
      // GENERATE AGENT RESPONSE
      //
      // Outlet identity is already stored in AgentSession.
      // We do NOT accept outletId from the client body.
      // --------------------------------------------------------

      const result =
        await generateAgentResponse(
          sessionId.trim(),
          message.trim(),
          outletId
        );

      // --------------------------------------------------------
      // RESPONSE
      // --------------------------------------------------------

      res.status(200).json({
        success: true,

        response:
          result.text,

        newSessionId:
          result.newSessionId ??
          null,

        receipt:
          result.receipt ??
          null,
      });
    } catch (error) {
      console.error(
        "Gemini error:",
        error
      );

      res.status(500).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Gemini request failed",
      });
    }
  };


// ============================================================
// CURRENT PAYMENT
// ============================================================

export const getCurrentPaymentController =
  async (
    req: AuthenticatedCounterRequest &
      Request<{
        sessionId: string;
      }>,
    res: Response
  ): Promise<void> => {
    try {
      const {
        sessionId,
      } = req.params;

      // --------------------------------------------------------
      // VALIDATE SESSION ID
      // --------------------------------------------------------

      if (
        typeof sessionId !== "string" ||
        !sessionId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "sessionId is required",
        });

        return;
      }

      // --------------------------------------------------------
      // LOAD AGENT SESSION
      // --------------------------------------------------------

      const session =
        await getSessionById(
          sessionId.trim()
        );

      // --------------------------------------------------------
      // VERIFY OUTLET OWNERSHIP
      // --------------------------------------------------------

      const outletId =
        req.counter?.outletId;

      if (
        !outletId ||
        session.outletId.toString() !==
          outletId
      ) {
        res.status(403).json({
          success: false,
          message:
            "Session does not belong to the authenticated outlet",
        });

        return;
      }

      // --------------------------------------------------------
      // ORDER REQUIRED
      // --------------------------------------------------------

      if (!session.orderId) {
        res.status(404).json({
          success: false,
          message:
            "No order exists for this session",
        });

        return;
      }

      // --------------------------------------------------------
      // FIND PAYMENT
      // --------------------------------------------------------

      const payment =
        await getPaymentByOrder(
          session.orderId,
          outletId

        );

      if (!payment) {
        res.status(404).json({
          success: false,
          message:
            "Payment not found",
        });

        return;
      }

      // --------------------------------------------------------
      // GENERATE UPI QR
      // --------------------------------------------------------

      let qr = null;

      if (
        payment.method === "upi" &&
        payment.status === "pending"
      ) {
        qr =
          await generateUpiQr({
            amount:
              payment.amount,

            orderId:
              session.orderId,
          });
      }

      // --------------------------------------------------------
      // RESPONSE
      // --------------------------------------------------------

      res.status(200).json({
        success: true,

        data: {
          orderId:
            session.orderId,

          paymentId:
            payment._id.toString(),

          amount:
            payment.amount,

          method:
            payment.method,

          status:
            payment.status,

          paidAt:
            payment.paidAt
              ? payment.paidAt.toISOString()
              : null,

          qr,
        },
      });
    } catch (error) {
      console.error(
        "Payment status error:",
        error
      );

      res.status(500).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to get payment status",
      });
    }
  };


// ============================================================
// CREATE AGENT SESSION
// ============================================================

export const createAgentSessionController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response
  ): Promise<void> => {
    try {
      // --------------------------------------------------------
      // OUTLET COMES ONLY FROM AUTHENTICATED COUNTER USER
      // --------------------------------------------------------

      const outletId =
        req.counter?.outletId;

      if (
        !outletId ||
        !outletId.trim()
      ) {
        res.status(403).json({
          success: false,
          message:
            "Outlet not assigned to counter",
        });

        return;
      }

      // --------------------------------------------------------
      // CREATE SESSION WITH OUTLET
      // --------------------------------------------------------

      const session =
        await createSession(
          outletId
        );

      // --------------------------------------------------------
      // RESPONSE
      // --------------------------------------------------------

      res.status(201).json({
        success: true,

        sessionId:
          session.sessionId,

        outletId:
          session.outletId.toString(),
      });
    } catch (error) {
      console.error(
        "Create agent session error:",
        error
      );

      res.status(500).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to create agent session",
      });
    }
  };