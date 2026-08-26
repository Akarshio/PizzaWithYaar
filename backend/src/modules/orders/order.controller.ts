import {
  Response,
} from "express";

import type {
  AuthenticatedCounterRequest,
} from "../counter/counterAuth.middleware.js";

import type {
  AuthenticatedAdminRequest,
} from "../admin/adminAuth.middleware.js";

import {
  calculateOrder,
  createOrder,
  getAllOrders,
  updateOrderStatus,
  acceptOrder,
  type OrderStatus,
} from "./order.service.js";


// ============================================================
// HELPERS
// ============================================================

const readOutletId = (
  value: unknown
): string | null => {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    return null;
  }

  return value.trim();
};


// ============================================================
// COUNTER - CALCULATE ORDER
// ============================================================

export const calculateOrderController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response
  ): Promise<void> => {

    try {
      const {
        items,
      } = req.body ?? {};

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

      const outletId =
        req.counter?.outletId;

      if (!outletId) {
        res.status(403).json({
          success: false,
          message:
            "Outlet not assigned to counter",
        });

        return;
      }

      const result =
        await calculateOrder(
          items,
          outletId
        );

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
// COUNTER - CREATE ORDER
// ============================================================

export const createOrderController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response
  ): Promise<void> => {

    try {
      const {
        items,
      } = req.body ?? {};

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

      const outletId =
        req.counter?.outletId;

      if (!outletId) {
        res.status(403).json({
          success: false,
          message:
            "Outlet not assigned to counter",
        });

        return;
      }

      const order =
        await createOrder(
          items,
          outletId
        );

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
// COUNTER - GET ALL ORDERS
// ============================================================

export const getAllOrdersController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response
  ): Promise<void> => {

    try {
      const outletId =
        req.counter?.outletId;

      if (!outletId) {
        res.status(403).json({
          success: false,
          message:
            "Outlet not assigned to counter",
        });

        return;
      }

      const orders =
        await getAllOrders(
          outletId
        );

      res.status(200).json({
        success: true,
        count:
          orders.length,
        data:
          orders,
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
// COUNTER - UPDATE ORDER STATUS
// ============================================================

export const updateOrderStatusController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response
  ): Promise<void> => {

    try {
      const {
        orderId,
      } = req.params;

      const {
        status,
      } = req.body ?? {};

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

      const validStatuses:
        OrderStatus[] = [
          "pending",
          "confirmed",
          "preparing",
          "ready",
          "delivery",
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

      const outletId =
        req.counter?.outletId;

      if (!outletId) {
        res.status(403).json({
          success: false,
          message:
            "Outlet not assigned to counter",
        });

        return;
      }

      const order =
        await updateOrderStatus(
          orderId.trim(),
          status as OrderStatus,
          outletId
        );

      res.status(200).json({
        success: true,
        data:
          order,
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


// ============================================================
// ADMIN - ACCEPT / CLAIM ORDER
//
// Any authenticated owner/manager may attempt to accept.
// MongoDB performs the actual single-winner race check.
// ============================================================

export const acceptAdminOrderController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const { orderId } = req.params;

      if (
        typeof orderId !== "string" ||
        !orderId.trim()
      ) {
        res.status(400).json({
          success: false,
          message: "Order ID is required",
        });
        return;
      }

      const requestedOutletId =
        readOutletId(req.body?.outletId);

      let outletId: string | null = null;

      if (req.admin?.role === "manager") {
        outletId = req.admin.outletId ?? null;

        if (!outletId) {
          res.status(403).json({
            success: false,
            message:
              "Manager is not assigned to an outlet",
          });
          return;
        }

        if (
          requestedOutletId &&
          requestedOutletId !== outletId
        ) {
          res.status(403).json({
            success: false,
            message:
              "Manager cannot access another outlet",
          });
          return;
        }
      } else if (req.admin?.role === "owner") {
        outletId = requestedOutletId;

        if (!outletId) {
          res.status(400).json({
            success: false,
            message:
              "outletId is required for owner",
          });
          return;
        }
      } else {
        res.status(403).json({
          success: false,
          message: "Insufficient permissions",
        });
        return;
      }

      const acceptedBy = req.admin?.id;

      if (
        !acceptedBy ||
        !acceptedBy.trim()
      ) {
        res.status(401).json({
          success: false,
          message:
            "Authenticated admin identity missing",
        });
        return;
      }

      const result = await acceptOrder(
        orderId.trim(),
        outletId,
        acceptedBy,
      );

      if (!result.accepted) {
        res.status(409).json({
          success: false,
          code: "ORDER_ALREADY_ACCEPTED",
          message:
            "Order has already been accepted",
          data: result.order,
        });
        return;
      }

      res.status(200).json({
        success: true,
        data: result.order,
      });
    } catch (error) {
      console.error(
        "Accept admin order error:",
        error,
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to accept order",
      });
    }
  };


// ============================================================
// ADMIN - GET ORDERS
//
// OWNER:
//   No outletId -> all outlets
//   outletId -> selected outlet
//
// MANAGER:
//   Always assigned outlet only
// ============================================================

export const getAdminOrdersController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response
  ): Promise<void> => {

    try {

      const requestedOutletId =
        readOutletId(
          req.query.outletId
        );

      // --------------------------------------------------------
      // MANAGER
      // --------------------------------------------------------

      if (
        req.admin?.role ===
        "manager"
      ) {
        const managerOutletId =
          req.admin.outletId;

        if (!managerOutletId) {
          res.status(403).json({
            success: false,
            message:
              "Manager is not assigned to an outlet",
          });

          return;
        }

        if (
          requestedOutletId &&
          requestedOutletId !==
            managerOutletId
        ) {
          res.status(403).json({
            success: false,
            message:
              "Manager cannot access another outlet",
          });

          return;
        }

        const orders =
          await getAllOrders(
            managerOutletId
          );

        res.status(200).json({
          success: true,
          count:
            orders.length,
          data:
            orders,
        });

        return;
      }

      // --------------------------------------------------------
      // OWNER
      // --------------------------------------------------------

      if (
        req.admin?.role ===
        "owner"
      ) {

        if (requestedOutletId) {
          const orders =
            await getAllOrders(
              requestedOutletId
            );

          res.status(200).json({
            success: true,
            count:
              orders.length,
            data:
              orders,
          });

          return;
        }

        // Owner needs all outlets.
        // getAllOrders() is intentionally outlet-scoped,
        // so aggregate all outlet queries here.

        const {
          Outlet,
        } =
          await import(
            "../outlets/outlet.model.js"
          );

        const outlets =
          await Outlet.find({
            active: true,
          })
            .select("_id")
            .lean();

        const orderGroups =
          await Promise.all(
            outlets.map(
              (outlet) =>
                getAllOrders(
                  outlet._id.toString()
                )
            )
          );

        const orders =
          orderGroups
            .flat()
            .sort(
              (a, b) =>
                new Date(
                  b.createdAt
                ).getTime() -
                new Date(
                  a.createdAt
                ).getTime()
            );

        res.status(200).json({
          success: true,
          count:
            orders.length,
          data:
            orders,
        });

        return;
      }

      res.status(403).json({
        success: false,
        message:
          "Insufficient permissions",
      });

    } catch (error) {

      console.error(
        "Get admin orders error:",
        error
      );

      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch admin orders",
      });
    }
  };


// ============================================================
// ADMIN - UPDATE ORDER STATUS
//
// OWNER:
//   outletId required.
//
// MANAGER:
//   authenticated outlet is enforced.
// ============================================================

export const updateAdminOrderStatusController =
  async (
    req:
      AuthenticatedAdminRequest,
    res: Response
  ): Promise<void> => {

    try {

      const {
        orderId,
      } = req.params;

      const {
        status,
      } = req.body ?? {};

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

      const validStatuses:
        OrderStatus[] = [
          "pending",
          "confirmed",
          "preparing",
          "ready",
          "delivery",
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

      const requestedOutletId =
        readOutletId(
          req.body?.outletId
        );

      // --------------------------------------------------------
      // MANAGER
      // --------------------------------------------------------

      if (
        req.admin?.role ===
        "manager"
      ) {

        const managerOutletId =
          req.admin.outletId;

        if (!managerOutletId) {
          res.status(403).json({
            success: false,
            message:
              "Manager is not assigned to an outlet",
          });

          return;
        }

        if (
          requestedOutletId &&
          requestedOutletId !==
            managerOutletId
        ) {
          res.status(403).json({
            success: false,
            message:
              "Manager cannot access another outlet",
          });

          return;
        }

        const order =
          await updateOrderStatus(
            orderId.trim(),
            status as OrderStatus,
            managerOutletId
          );

        res.status(200).json({
          success: true,
          data:
            order,
        });

        return;
      }

      // --------------------------------------------------------
      // OWNER
      // --------------------------------------------------------

      if (
        req.admin?.role ===
        "owner"
      ) {

        if (!requestedOutletId) {
          res.status(400).json({
            success: false,
            message:
              "outletId is required for owner",
          });

          return;
        }

        const order =
          await updateOrderStatus(
            orderId.trim(),
            status as OrderStatus,
            requestedOutletId
          );

        res.status(200).json({
          success: true,
          data:
            order,
        });

        return;
      }

      res.status(403).json({
        success: false,
        message:
          "Insufficient permissions",
      });

    } catch (error) {

      console.error(
        "Admin update order status error:",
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