import type {
  NextFunction,
  Request,
  Response,
} from "express";

import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import CustomerSession from "./customerSession.model.js";
import { getVerifiedCustomerSessionDeviceIdentityHash } from "./phoneNumberOfferDeviceIdentity.js";

export interface AuthenticatedCustomerRequest
  extends Request {
  customer?: {
    id: string;
    sessionId?: string;
    deviceIdentityHash?: string | null;
  };
}

const getJwtSecret = (): string => {
  const secret =
    process.env.CUSTOMER_JWT_SECRET;

  if (!secret) {
    throw new Error(
      "CUSTOMER_JWT_SECRET is not configured",
    );
  }

  return secret;
};

export const requireCustomerAuth =
  (
    req: AuthenticatedCustomerRequest,
    res: Response,
    next: NextFunction,
  ): void => {
    try {
      const authorization =
        req.headers.authorization;

      if (
        !authorization ||
        !authorization.startsWith(
          "Bearer ",
        )
      ) {
        res.status(401).json({
          success: false,
          message:
            "Customer authentication required",
        });
        return;
      }

      const token =
        authorization
          .slice(7)
          .trim();

      const decoded =
        jwt.verify(
          token,
          getJwtSecret(),
        ) as jwt.JwtPayload;

      if (
        decoded.type !==
          "customer" ||
        typeof decoded.sub !==
          "string"
      ) {
        res.status(401).json({
          success: false,
          message:
            "Invalid customer token",
        });
        return;
      }

      req.customer = {
        id: decoded.sub,
        ...(typeof decoded.sid === "string" && mongoose.isValidObjectId(decoded.sid)
          ? { sessionId: decoded.sid }
          : {}),
      };

      next();
    } catch {
      res.status(401).json({
        success: false,
        message:
          "Invalid or expired customer session",
      });
    }
  };

/**
 * Resolve the device hash from the active server-side OTP session. A client
 * cannot provide or override this value in an order/offer request body.
 * Legacy access tokens without a session id intentionally resolve to null;
 * unrestricted offers still work, while device-restricted offers fail closed.
 */
export const requireCustomerDeviceIdentity = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const customer = req.customer;
  if (!customer?.id) {
    res.status(401).json({
      success: false,
      message: "Customer authentication required",
    });
    return;
  }

  if (!customer.sessionId) {
    customer.deviceIdentityHash = null;
    next();
    return;
  }

  try {
    const session = await CustomerSession.findOne({
      _id: customer.sessionId,
      customerId: customer.id,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    })
      .select("deviceIdentityHash deviceIdentityVerifiedAt")
      .lean();

    customer.deviceIdentityHash =
      getVerifiedCustomerSessionDeviceIdentityHash(session);
    next();
  } catch {
    // Device identity is optional for ordinary orders and unrestricted offers.
    // Restricted Phone Number Offers fail closed downstream when this value is
    // null; do not turn a device-session lookup failure into an order outage.
    customer.deviceIdentityHash = null;
    next();
  }
};

/** Skip the session lookup entirely for normal orders without a Phone Number Offer. */
export const requireCustomerDeviceIdentityForOrder = (
  req: AuthenticatedCustomerRequest,
  res: Response,
  next: NextFunction,
): void => {
  const offerId = req.body?.phoneNumberOfferId;
  if (typeof offerId !== "string" || !offerId.trim()) {
    if (req.customer) req.customer.deviceIdentityHash = null;
    next();
    return;
  }
  void requireCustomerDeviceIdentity(req, res, next);
};
