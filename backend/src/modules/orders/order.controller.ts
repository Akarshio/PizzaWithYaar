import {
  Request,
  Response,
} from "express";

import {
  calculateOrder,
  createOrder,
  getAllOrders,
  updateOrderStatus,
  type OrderStatus,
} from "./order.service.js";


// ============================================================
// CALCULATE ORDER
// ============================================================

export const calculateOrderController =
  async (
    req: Request,
    res: Response
  ): Promise<void> => {
    try {
      const {
        items,
      } = req.body;

      if (
        !Array.isArray(items) ||
        items.length === 0
      ) {
        res.status(400).json({
          success: false,
          message:
            "At least one item is required",
        });

        return;
      }

      const result =
        await calculateOrder(items);

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      console.error(
        "Calculate order error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to calculate order",
      });
    }
  };


// ============================================================
// CREATE ORDER
// ============================================================

export const createOrderController =
  async (
    req: Request,
    res: Response
  ): Promise<void> => {
    try {
      const {
        items,
      } = req.body;

      if (
        !Array.isArray(items) ||
        items.length === 0
      ) {
        res.status(400).json({
          success: false,
          message:
            "At least one item is required",
        });

        return;
      }

      const order =
        await createOrder(items);

      res.status(201).json({
        success: true,
        data: order,
      });
    } catch (error) {
      console.error(
        "Create order error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to create order",
      });
    }
  };


// ============================================================
// GET ALL ORDERS
// ============================================================

export const getAllOrdersController =
  async (
    _req: Request,
    res: Response
  ): Promise<void> => {
    try {
      const orders =
        await getAllOrders();

      res.status(200).json({
        success: true,
        count: orders.length,
        data: orders,
      });
    } catch (error) {
      console.error(
        "Get all orders error:",
        error
      );

      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch orders",
      });
    }
  };


// ============================================================
// UPDATE ORDER STATUS
// ============================================================

export const updateOrderStatusController =
  async (
    req: Request<{
      orderId: string;
    }>,
    res: Response
  ): Promise<void> => {
    try {
      const {
        orderId,
      } = req.params;

      const {
        status,
      } = req.body;


      if (
        typeof orderId !== "string" ||
        !orderId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Order ID is required",
        });

        return;
      }


      const validStatuses: OrderStatus[] =
        [
          "pending",
          "confirmed",
          "completed",
          "cancelled",
        ];


      if (
        typeof status !== "string" ||
        !validStatuses.includes(
          status as OrderStatus
        )
      ) {
        res.status(400).json({
          success: false,
          message:
            "Invalid order status",
        });

        return;
      }


      const order =
        await updateOrderStatus(
          orderId.trim(),
          status as OrderStatus
        );


      res.status(200).json({
        success: true,
        data: order,
      });
    } catch (error) {
      console.error(
        "Update order status error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to update order status",
      });
    }
  };