import type {
  NextFunction,
  Request,
  Response,
} from "express";

import jwt from "jsonwebtoken";

export interface AuthenticatedCustomerRequest
  extends Request {
  customer?: {
    id: string;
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