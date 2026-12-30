import type {
  Response,
} from "express";

import type {
  AuthenticatedCounterRequest,
} from "../counter/counterAuth.middleware.js";

import type {
  AuthenticatedAdminRequest,
} from "../admin/adminAuth.middleware.js";

import type {
  AuthenticatedCustomerRequest,
} from "../customers/customerAuth.middleware.js";

import {
  OutletCodUnavailableError,
} from "../outlets/outletCodRestriction.service.js";
import { PhoneNumberOfferDeviceRestrictionError } from "../phone-number-offers/phone-number-offer.service.js";
import { isGoogleRoutesDistanceUnavailableError } from "../location/googleMaps.service.js";

import {
  calculateOrder,
  createOrder,
  createCustomerOrder,
  getAllOrders,
  getCustomerOrders,
  getCustomerOrderById,
  cancelCustomerOrder,
  updateOrderStatus,
  acceptOrder,
  cancelAdminOrder,
  type OrderStatus,
  type CreateOrderItemInput,
  type CreateCustomerOrderInput,
} from "./order.service.js";

// ============================================================
// HELPERS
// ============================================================

const readOutletId = (
  value: unknown,
): string | null => {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    return null;
  }

  return value.trim();
};

const readStringParam = (
  value:
    | string
    | string[]
    | undefined,
): string | null => {
  if (
    Array.isArray(value)
  ) {
    return value[0]?.trim() || null;
  }

  if (
    typeof value !== "string"
  ) {
    return null;
  }

  return value.trim() || null;
};

// ============================================================
// COUNTER - CALCULATE ORDER
// ============================================================

export const calculateOrderController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response,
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
          items as CreateOrderItemInput[],
          outletId,
        );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      console.error(
        "Calculate order error:",
        error,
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
    res: Response,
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
          items as CreateOrderItemInput[],
          outletId,
        );

      res.status(201).json({
        success: true,
        data: order,
      });
    } catch (error) {
      console.error(
        "Create order error:",
        error,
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
    res: Response,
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
          outletId,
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
        error,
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
    res: Response,
  ): Promise<void> => {
    try {
      const orderId =
        readStringParam(
          req.params.orderId,
        );

      const {
        status,
      } = req.body ?? {};

      if (
        !orderId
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
        typeof status !==
          "string" ||
        !validStatuses.includes(
          status as OrderStatus,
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
          orderId,
          status as OrderStatus,
          outletId,
        );

      res.status(200).json({
        success: true,
        data: order,
      });
    } catch (error) {
      console.error(
        "Update order status error:",
        error,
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
// ADMIN - OWNER CANCEL ORDER
// ============================================================

export const cancelAdminOrderController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response,
  ): Promise<void> => {
    try {
      if (req.admin?.role !== "owner") {
        res.status(403).json({
          success: false,
          message: "Only an owner can cancel an order",
        });
        return;
      }

      const orderId = readStringParam(req.params.orderId);
      const outletId = readOutletId(req.body?.outletId);
      const reason =
        typeof req.body?.reason === "string"
          ? req.body.reason
          : undefined;

      if (!orderId) {
        res.status(400).json({
          success: false,
          message: "Order ID is required",
        });
        return;
      }

      if (!outletId) {
        res.status(400).json({
          success: false,
          message: "outletId is required for owner",
        });
        return;
      }

      const result = await cancelAdminOrder(
        orderId,
        outletId,
        reason,
      );

      res.status(200).json({
        success: true,
        data: result.order,
      });
    } catch (error) {
      console.error("Cancel admin order error:", error);
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to cancel order",
      });
    }
  };

// ============================================================
// ADMIN - ACCEPT / CLAIM ORDER
// ============================================================

export const acceptAdminOrderController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const orderId =
        readStringParam(
          req.params.orderId,
        );

      if (!orderId) {
        res.status(400).json({
          success: false,
          message:
            "Order ID is required",
        });

        return;
      }

      const requestedOutletId =
        readOutletId(
          req.body?.outletId,
        );

      let outletId:
        string | null = null;

      // --------------------------------------------------------
      // MANAGER
      // --------------------------------------------------------

      if (
        req.admin?.role ===
        "manager"
      ) {
        outletId =
          req.admin.outletId ??
          null;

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
          requestedOutletId !==
            outletId
        ) {
          res.status(403).json({
            success: false,
            message:
              "Manager cannot access another outlet",
          });

          return;
        }
      }

      // --------------------------------------------------------
      // OWNER
      // --------------------------------------------------------

      else if (
        req.admin?.role ===
        "owner"
      ) {
        outletId =
          requestedOutletId;

        if (!outletId) {
          res.status(400).json({
            success: false,
            message:
              "outletId is required for owner",
          });

          return;
        }
      }

      else {
        res.status(403).json({
          success: false,
          message:
            "Insufficient permissions",
        });

        return;
      }

      const acceptedBy =
        req.admin?.id;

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

      const result =
        await acceptOrder(
          orderId,
          outletId,
          acceptedBy,
        );

      if (!result.accepted) {
        res.status(409).json({
          success: false,
          code:
            "ORDER_ALREADY_ACCEPTED",
          message:
            "Order has already been accepted",
          data:
            result.order,
        });

        return;
      }

      res.status(200).json({
        success: true,
        data:
          result.order,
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
// ============================================================

export const getAdminOrdersController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const requestedOutletId =
        readOutletId(
          req.query.outletId,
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
            managerOutletId,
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
        if (
          requestedOutletId
        ) {
          const orders =
            await getAllOrders(
              requestedOutletId,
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
                  outlet._id.toString(),
                ),
            ),
          );

        const orders =
          orderGroups
            .flat()
            .sort(
              (a, b) =>
                new Date(
                  b.createdAt,
                ).getTime() -
                new Date(
                  a.createdAt,
                ).getTime(),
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
        error,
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
// ============================================================

export const updateAdminOrderStatusController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const orderId =
        readStringParam(
          req.params.orderId,
        );

      const {
        status,
      } = req.body ?? {};

      if (
        !orderId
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
        typeof status !==
          "string" ||
        !validStatuses.includes(
          status as OrderStatus,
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
          req.body?.outletId,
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
            orderId,
            status as OrderStatus,
            managerOutletId,
          );

        res.status(200).json({
          success: true,
          data: order,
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
        if (
          !requestedOutletId
        ) {
          res.status(400).json({
            success: false,
            message:
              "outletId is required for owner",
          });

          return;
        }

        const order =
          await updateOrderStatus(
            orderId,
            status as OrderStatus,
            requestedOutletId,
          );

        res.status(200).json({
          success: true,
          data: order,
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
        error,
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
// CUSTOMER - CREATE ORDER
// ============================================================

export const createCustomerOrderController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId =
        req.customer?.id;

      if (!customerId) {
        res.status(401).json({
          success: false,
          message:
            "Customer authentication required",
        });

        return;
      }

      const {
        items,
        outletId,
        addressId,
        paymentMethod,
        couponCode,
        phoneNumberOfferId,
        fulfillmentType,
        latitude,
        longitude,
        paymentAttemptFingerprint,
      } =
        req.body ?? {};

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

      if (
        typeof outletId !==
        "string" ||
        !outletId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Outlet is required",
        });

        return;
      }

      const resolvedFulfillmentType =
        fulfillmentType === "takeaway"
          ? "takeaway"
          : "delivery";

      if (
        resolvedFulfillmentType === "delivery" &&
        (typeof addressId !== "string" || !addressId.trim())
      ) {
        res.status(400).json({
          success: false,
          message: "Delivery address is required",
        });
        return;
      }

      if (
        resolvedFulfillmentType === "takeaway" &&
        (typeof latitude !== "number" || typeof longitude !== "number")
      ) {
        res.status(400).json({
          success: false,
          message: "Current location is required for Take Away",
        });
        return;
      }

      if (
        paymentMethod !==
          "upi" &&
        paymentMethod !==
          "cash"
      ) {
        res.status(400).json({
          success: false,
          message:
            "Payment method must be upi or cash",
        });

        return;
      }

      const rawIdempotencyKey =
        req.header("Idempotency-Key")?.trim() || "";

      if (rawIdempotencyKey.length > 200) {
        res.status(400).json({
          success: false,
          message: "Idempotency-Key is too long",
        });
        return;
      }

      const input:
        CreateCustomerOrderInput =
        {
          items:
            items as CreateOrderItemInput[],

          outletId:
            outletId.trim(),

          ...(typeof addressId === "string" && addressId.trim()
            ? { addressId: addressId.trim() }
            : {}),
          fulfillmentType: resolvedFulfillmentType,
          ...(resolvedFulfillmentType === "takeaway"
            ? { latitude, longitude }
            : {}),
          paymentMethod,

          couponCode:
            typeof couponCode === "string"
              ? couponCode.trim()
              : undefined,
          ...(typeof phoneNumberOfferId === "string" && phoneNumberOfferId.trim()
            ? { phoneNumberOfferId: phoneNumberOfferId.trim() }
            : {}),
          deviceIdentityHash: req.customer?.deviceIdentityHash ?? null,
          ...(rawIdempotencyKey
            ? { idempotencyKey: rawIdempotencyKey }
            : {}),
          ...(paymentMethod === "upi" &&
          typeof paymentAttemptFingerprint === "string" &&
          paymentAttemptFingerprint.trim()
            ? { paymentAttemptFingerprint: paymentAttemptFingerprint.trim() }
            : {}),
        };

      const result =
        await createCustomerOrder(
          customerId,
          input,
        );

      // Keep the existing Customer App response contract:
      // data is the order object. Payment is persisted atomically
      // alongside it in the same MongoDB transaction.
      res.status(result.idempotentReplay ? 200 : 201).json({
        success: true,
        data: result.order,
        payment: result.payment,
        paymentAttempt: result.paymentAttempt ?? null,
        idempotentReplay: result.idempotentReplay === true,
      });
    } catch (error) {
      console.error(
        "Create customer order error:",
        error,
      );

      const outletCodUnavailable = error instanceof OutletCodUnavailableError;
      const phoneOfferDeviceRestriction = error instanceof PhoneNumberOfferDeviceRestrictionError;
      const roadDistanceUnavailable = isGoogleRoutesDistanceUnavailableError(error);
      res.status(
        roadDistanceUnavailable
          ? 503
          : outletCodUnavailable || phoneOfferDeviceRestriction
            ? 409
            : 400,
      ).json({
        success: false,
        ...(
          outletCodUnavailable
            ? { code: "OUTLET_COD_TEMPORARILY_UNAVAILABLE" }
            : phoneOfferDeviceRestriction
              ? { code: error.code }
              : {}
        ),
        message:
          error instanceof Error
            ? error.message
            : "Failed to create customer order",
      });
    }
  };

// ============================================================
// CUSTOMER - GET MY ORDERS
// ============================================================

export const getCustomerOrdersController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId =
        req.customer?.id;

      if (!customerId) {
        res.status(401).json({
          success: false,
          message:
            "Customer authentication required",
        });

        return;
      }

      const orders =
        await getCustomerOrders(
          customerId,
        );

      res.status(200).json({
        success: true,
        count:
          orders.length,
        data: {
          orders,
        },
      });
    } catch (error) {
      console.error(
        "Get customer orders error:",
        error,
      );

      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch customer orders",
      });
    }
  };

// ============================================================
// CUSTOMER - GET SINGLE ORDER
// ============================================================

export const getCustomerOrderController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId =
        req.customer?.id;

      const orderId =
        readStringParam(
          req.params.orderId,
        );

      if (!customerId) {
        res.status(401).json({
          success: false,
          message:
            "Customer authentication required",
        });

        return;
      }

      if (!orderId) {
        res.status(400).json({
          success: false,
          message:
            "Order ID is required",
        });

        return;
      }

      const order =
        await getCustomerOrderById(
          customerId,
          orderId,
        );

      res.status(200).json({
        success: true,
        data: {
          order,
        },
      });
    } catch (error) {
      console.error(
        "Get customer order error:",
        error,
      );

      res.status(404).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Order not found",
      });
    }
  };

// ============================================================
// CUSTOMER - CANCEL ORDER
//
// First 60 seconds only.
// Paid + unpaid both allowed.
// ============================================================

export const cancelCustomerOrderController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId =
        req.customer?.id;

      const orderId =
        readStringParam(
          req.params.orderId,
        );

      if (!customerId) {
        res.status(401).json({
          success: false,
          message:
            "Customer authentication required",
        });

        return;
      }

      if (!orderId) {
        res.status(400).json({
          success: false,
          message:
            "Order ID is required",
        });

        return;
      }

      const body = req.body ?? {};

      const cancellationReason =
        typeof body.reason === "string"
          ? body.reason.trim()
          : "";

      const result =
        await cancelCustomerOrder(
          customerId,
          orderId,
          cancellationReason,
        );

      res.status(200).json({
        success: true,
        message:
          "Order cancelled successfully",
        data: result,
      });
    } catch (error) {
      console.error(
        "Cancel customer order error:",
        error,
      );

      const message =
        error instanceof Error
          ? error.message
          : "Failed to cancel order";

      const status =
        message === "Order not found"
          ? 404
          : message ===
              "Order cancellation window has expired"
            ? 409
            : 400;

      res.status(status).json({
        success: false,
        message,
      });
    }
  };