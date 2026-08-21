import {
  Request,
  Response,
} from "express";

import type {
  AuthenticatedCounterRequest,
} from "./counterAuth.middleware.js";

import {
  changeCounterPassword,
  createCounterSession,
  deleteAllCounterSessions,
  deleteCounterSession,
  findCounterUserByUserId,
  getAllCounterUsers,
  getCounterPublicUser,
  getCounterUserById,
  setCounterUserStatus,
  verifyCounterPassword,
} from "./counterAuth.service.js";

// ============================================================
// COUNTER LOGIN
// ============================================================

export const counterLoginController =
  async (
    req: Request,
    res: Response
  ): Promise<void> => {
    try {
      const {
        userId,
        password,
      } = req.body ?? {};

      if (
        typeof userId !== "string" ||
        typeof password !== "string"
      ) {
        res.status(400).json({
          success: false,
          message:
            "User ID and password are required",
        });

        return;
      }

      const counterUser =
        await findCounterUserByUserId(userId);

      if (
        !counterUser ||
        !counterUser.active
      ) {
        res.status(401).json({
          success: false,
          message:
            "Invalid user ID or password",
        });

        return;
      }

      const valid =
        await verifyCounterPassword(
          password,
          counterUser.passwordHash
        );

      if (!valid) {
        res.status(401).json({
          success: false,
          message:
            "Invalid user ID or password",
        });

        return;
      }

      // ========================================================
      // OUTLET MUST COME FROM THE AUTHENTICATED COUNTER USER
      // ========================================================

      if (!counterUser.outletId) {
        res.status(403).json({
          success: false,
          message:
            "Counter user is not assigned to an outlet",
        });

        return;
      }

      const session =
        await createCounterSession(
          counterUser._id.toString(),
          counterUser.outletId.toString()
        );

      res.status(200).json({
        success: true,

        data: {
          sessionId:
            session.sessionId,

          expiresAt:
            session.expiresAt,

          user:
            getCounterPublicUser(
              counterUser
            ),
        },
      });
    } catch (error) {
      console.error(
        "Counter login error:",
        error
      );

      res.status(500).json({
        success: false,
        message:
          "Unable to login counter user",
      });
    }
  };

// ============================================================
// COUNTER LOGOUT
// ============================================================

export const counterLogoutController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response
  ): Promise<void> => {
    try {
      await deleteCounterSession(
        req.counterSessionId ?? ""
      );

      res.status(200).json({
        success: true,
        message:
          "Counter session logged out",
      });
    } catch (error) {
      console.error(
        "Counter logout error:",
        error
      );

      res.status(500).json({
        success: false,
        message:
          "Unable to logout counter user",
      });
    }
  };

// ============================================================
// GET CURRENT COUNTER USER
// ============================================================

export const getCounterMeController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response
  ): Promise<void> => {
    res.status(200).json({
      success: true,

      data: {
        user:
          req.counter,
      },
    });
  };

// ============================================================
// CHANGE COUNTER PASSWORD
// OWNER ONLY VIA ROUTE
// ============================================================

export const changeCounterPasswordController =
  async (
    req: Request<{ id: string }>,
    res: Response
  ): Promise<void> => {
    try {
      const {
        newPassword,
      } = req.body ?? {};

      if (
        typeof newPassword !== "string"
      ) {
        res.status(400).json({
          success: false,
          message:
            "New password is required",
        });

        return;
      }

      const result =
        await changeCounterPassword(
          req.params.id,
          newPassword
        );

      res.status(200).json({
        success: true,

        message:
          "Counter password changed. All counter devices must login again.",

        data:
          result,
      });
    } catch (error) {
      res.status(400).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to change counter password",
      });
    }
  };

// ============================================================
// GET ALL COUNTER USERS
// OWNER ONLY VIA ROUTE
// ============================================================

export const getCounterUsersController =
  async (
    _req: Request,
    res: Response
  ): Promise<void> => {
    try {
      const users =
        await getAllCounterUsers();

      res.status(200).json({
        success: true,

        count:
          users.length,

        data:
          users.map(
            (user) =>
              getCounterPublicUser(
                user
              )
          ),
      });
    } catch (error) {
      console.error(
        "Get counter users error:",
        error
      );

      res.status(500).json({
        success: false,
        message:
          "Failed to fetch counter users",
      });
    }
  };

// ============================================================
// UPDATE COUNTER STATUS
// OWNER ONLY VIA ROUTE
// ============================================================

export const updateCounterStatusController =
  async (
    req: Request<{ id: string }>,
    res: Response
  ): Promise<void> => {
    try {
      const {
        active,
      } = req.body ?? {};

      if (
        typeof active !== "boolean"
      ) {
        res.status(400).json({
          success: false,
          message:
            "active must be boolean",
        });

        return;
      }

      const user =
        await setCounterUserStatus(
          req.params.id,
          active
        );

      res.status(200).json({
        success: true,

        data:
          user,

        message:
          active
            ? "Counter user activated"
            : "Counter user deactivated and all sessions logged out",
      });
    } catch (error) {
      res.status(400).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to update counter status",
      });
    }
  };

// ============================================================
// LOGOUT ALL COUNTER SESSIONS
// OWNER ONLY VIA ROUTE
// ============================================================

export const logoutAllCounterSessionsController =
  async (
    req: Request<{ id: string }>,
    res: Response
  ): Promise<void> => {
    try {
      const user =
        await getCounterUserById(
          req.params.id
        );

      if (!user) {
        res.status(404).json({
          success: false,
          message:
            "Counter user not found",
        });

        return;
      }

      const result =
        await deleteAllCounterSessions(
          user._id.toString()
        );

      res.status(200).json({
        success: true,

        message:
          "All counter sessions logged out",

        deletedCount:
          result.deletedCount ?? 0,
      });
    } catch (error) {
      console.error(
        "Logout all counter sessions error:",
        error
      );

      res.status(500).json({
        success: false,
        message:
          "Failed to logout counter sessions",
      });
    }
  };