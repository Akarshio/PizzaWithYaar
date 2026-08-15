import { Request, Response } from "express";
import {
  createPayment,
  getPaymentByOrder,
  markPaymentAsFailed,
  markPaymentAsPaid,
} from "./payment.service.js";

export const createPaymentController = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { orderId, method } = req.body;

    if (
      typeof orderId !== "string" ||
      !["upi", "cash"].includes(method)
    ) {
      res.status(400).json({
        success: false,
        message: "Valid orderId and payment method are required",
      });
      return;
    }

    const payment = await createPayment(orderId, method);

    res.status(201).json({
      success: true,
      data: payment,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to create payment",
    });
  }
};

export const markPaymentPaidController = async (
  req: Request<{ id: string }>,
  res: Response
): Promise<void> => {
  try {
    const { transactionId } = req.body;

    const payment = await markPaymentAsPaid(
      req.params.id,
      transactionId
    );

    res.status(200).json({
      success: true,
      data: payment,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to mark payment as paid",
    });
  }
};

export const markPaymentFailedController = async (
  req: Request<{ id: string }>,
  res: Response
): Promise<void> => {
  try {
    const payment = await markPaymentAsFailed(
      req.params.id
    );

    res.status(200).json({
      success: true,
      data: payment,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to mark payment as failed",
    });
  }
};

export const getPaymentController = async (
  req: Request<{ orderId: string }>,
  res: Response
): Promise<void> => {
  try {
    const payment = await getPaymentByOrder(
      req.params.orderId
    );

    if (!payment) {
      res.status(404).json({
        success: false,
        message: "Payment not found",
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: payment,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to get payment",
    });
  }
};