import type {
  Request,
  Response,
} from "express";

import {
  logout,
  refreshSession,
  sendOtp,
  CustomerOtpSendError,
  verifyOtp,
  getCustomerById,
  updateCustomerProfile,
  deleteCustomerAccount,
} from "./customer.service.js";

import type {
  AuthenticatedCustomerRequest,
} from "./customerAuth.middleware.js";

import {
  createCustomerOrder,
} from "../orders/order.service.js";

import type {
  CreateCustomerOrderInput,
} from "../orders/order.service.js";


// ============================================================
// CUSTOMER AUTH
// ============================================================

export const sendOtpController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const {
        phone,
      } = req.body ?? {};

      if (
        typeof phone !== "string" ||
        !phone.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Phone number is required",
        });

        return;
      }

      const data =
        await sendOtp(phone);

      res.status(200).json({
        success: true,
        data,
      });
    } catch (error) {
      const statusCode =
        error instanceof CustomerOtpSendError
          ? error.statusCode
          : 400;
      const retryAfterSeconds =
        error instanceof CustomerOtpSendError
          ? error.retryAfterSeconds
          : undefined;

      if (retryAfterSeconds != null) {
        res.setHeader(
          "Retry-After",
          String(retryAfterSeconds),
        );
      }

      res.status(statusCode).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to send OTP",
      });
    }
  };


export const verifyOtpController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const {
        phone,
        otp,
        deviceId,
      } = req.body ?? {};

      if (
        typeof phone !== "string" ||
        !phone.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Phone number is required",
        });

        return;
      }

      if (
        typeof otp !== "string" ||
        !otp.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "OTP is required",
        });

        return;
      }

      const data =
        await verifyOtp(
          phone,
          otp,
          typeof deviceId === "string"
            ? deviceId
            : undefined,
        );

      res.status(200).json({
        success: true,
        data,
      });
    } catch (error) {
      res.status(401).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "OTP verification failed",
      });
    }
  };


export const refreshController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const {
        refreshToken,
      } = req.body ?? {};

      if (
        typeof refreshToken !== "string" ||
        !refreshToken.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Refresh token is required",
        });

        return;
      }

      const data =
        await refreshSession(
          refreshToken,
        );

      res.status(200).json({
        success: true,
        data,
      });
    } catch (error) {
      res.status(401).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Session refresh failed",
      });
    }
  };


export const logoutController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const {
        refreshToken,
      } = req.body ?? {};

      if (
        typeof refreshToken === "string" &&
        refreshToken.trim()
      ) {
        await logout(
          refreshToken,
        );
      }

      res.status(200).json({
        success: true,
        message:
          "Logged out successfully",
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Logout failed",
      });
    }
  };


// ============================================================
// CUSTOMER PROFILE
// ============================================================

export const getMeController =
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

      const customer =
        await getCustomerById(
          customerId,
        );

      res.status(200).json({
        success: true,
        data: {
          customer,
        },
      });
    } catch (error) {
      res.status(404).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to get customer profile",
      });
    }
  };


export const updateMeController =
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
        name,
      } = req.body ?? {};

      if (
        typeof name !== "string"
      ) {
        res.status(400).json({
          success: false,
          message:
            "Name is required",
        });

        return;
      }

      const customer =
        await updateCustomerProfile(
          customerId,
          name,
        );

      res.status(200).json({
        success: true,
        data: {
          customer,
        },
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to update profile",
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

      const body =
        req.body ?? {};

      const input: CreateCustomerOrderInput =
        {
          items:
            body.items,

          outletId:
            typeof body.outletId === "string"
              ? body.outletId
              : "",

          addressId:
            typeof body.addressId === "string"
              ? body.addressId
              : "",

          paymentMethod:
            body.paymentMethod,
        };

      if (
        !Array.isArray(input.items) ||
        input.items.length === 0
      ) {
        res.status(400).json({
          success: false,
          message:
            "At least one item is required",
        });

        return;
      }

      if (
        !input.outletId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Outlet is required",
        });

        return;
      }

      if (
        !(input.addressId ?? "").trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Delivery address is required",
        });

        return;
      }

      if (
        input.paymentMethod !== "cash" &&
        input.paymentMethod !== "upi"
      ) {
        res.status(400).json({
          success: false,
          message:
            "Invalid payment method",
        });

        return;
      }

      const order =
        await createCustomerOrder(
          customerId,
          input,
        );

      res.status(201).json({
        success: true,
        data: order,
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to create customer order",
      });
    }
  };

// ============================================================
// CUSTOMER - DELETE ACCOUNT
// ============================================================

export const deleteMyAccountController =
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

      const result =
        await deleteCustomerAccount(
          customerId,
        );

      res.status(200).json({
        success: true,
        message:
          "Customer account deleted successfully",
        data: {
          deleted: result.deleted,
        },
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to delete customer account",
      });
    }
  };

