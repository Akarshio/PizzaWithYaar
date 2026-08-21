import {
  NextFunction,
  Request,
  Response,
} from "express";

import {
  getCounterSession,
  getCounterUserById,
  getCounterPublicUser,
} from "./counterAuth.service.js";

export interface AuthenticatedCounterRequest
  extends Request {
  counter?: {
    id: string;
    userId: string;
    name: string;
    outletId: string;
    active: boolean;
  };
  counterSessionId?: string;
}

const SESSION_HEADER =
  "x-counter-session";

export const requireCounterAuth =
  async (
    req: AuthenticatedCounterRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const sessionId =
        req.headers[SESSION_HEADER] as
          | string
          | undefined;

      if (!sessionId || !sessionId.trim()) {
        res.status(401).json({
          success: false,
          message:
            "Counter authentication required",
        });
        return;
      }

      const session =
        await getCounterSession(
          sessionId.trim()
        );

      if (!session) {
        res.status(401).json({
          success: false,
          message:
            "Invalid or expired counter session",
        });
        return;
      }

      const counterUser =
        await getCounterUserById(
          session.counterUserId.toString()
        );

      if (!counterUser) {
        res.status(401).json({
          success: false,
          message:
            "Counter user not found",
        });
        return;
      }

      if (!counterUser.active) {
        res.status(403).json({
          success: false,
          message:
            "Counter account inactive",
        });
        return;
      }

      if (
        session.outletId.toString() !==
        counterUser.outletId.toString()
      ) {
        res.status(403).json({
          success: false,
          message:
            "Counter outlet mismatch",
        });
        return;
      }

      req.counter =
        getCounterPublicUser(counterUser);

      req.counterSessionId =
        session.sessionId;

      next();
    } catch (error) {
      console.error(
        "Counter authentication error:",
        error
      );

      res.status(500).json({
        success: false,
        message:
          "Counter authentication failed",
      });
    }
  };
