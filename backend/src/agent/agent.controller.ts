import { Request, Response } from "express";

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
    req: Request,
    res: Response
  ): Promise<void> => {

    try {

      const {
        sessionId,
        message,
      } = req.body;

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

      const result =
        await generateAgentResponse(
          sessionId,
          message.trim()
        );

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
    req: Request<{
      sessionId: string;
    }>,
    res: Response
  ): Promise<void> => {

    try {

      const {
        sessionId,
      } = req.params;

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

      const session =
        await getSessionById(
          sessionId
        );

      if (!session.orderId) {
        res.status(404).json({
          success: false,
          message:
            "No order exists for this session",
        });

        return;
      }

      const payment =
        await getPaymentByOrder(
          session.orderId
        );

      if (!payment) {
        res.status(404).json({
          success: false,
          message:
            "Payment not found",
        });

        return;
      }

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
    _req: Request,
    res: Response
  ): Promise<void> => {

    try {

      const session =
        await createSession();

      res.status(201).json({
        success: true,

        sessionId:
          session.sessionId,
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