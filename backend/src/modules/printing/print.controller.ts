import { Request, Response } from "express";
import { Order } from "../orders/order.model.js";
import { generateReceipt } from "./print.service.js";

export const printReceiptController = async (
  req: Request<{ orderId: string }>,
  res: Response
): Promise<void> => {
  try {
    const { orderId } = req.params;

    const order = await Order.findOne({
      orderId,
    });

    if (!order) {
      res.status(404).json({
        success: false,
        message: "Order not found",
      });
      return;
    }

    if (order.paymentStatus !== "paid") {
      res.status(400).json({
        success: false,
        message: "Order payment is not completed",
      });
      return;
    }

    const receipt = generateReceipt(order);

    res.status(200).json({
      success: true,
      orderId: order.orderId,
      receipt,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to generate receipt",
    });
  }
};