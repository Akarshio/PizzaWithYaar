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
  deleteCounterSession,
  findCounterUserByUserId,
  getCounterPublicUser,
  verifyCounterPassword,
} from "./counterAuth.service.js";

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

      const session =
        await createCounterSession(
          counterUser._id.toString()
        );

      res.status(200).json({
        success: true,
        data: {
          sessionId:
            session.sessionId,
          expiresAt:
            session.expiresAt,
          user:
            getCounterPublicUser(counterUser),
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

export const getCounterMeController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response
  ): Promise<void> => {
    res.status(200).json({
      success: true,
      data: {
        user: req.counter,
      },
    });
  };

export const changeCounterPasswordController =
  async (
    req: Request<{ id: string }>,
    res: Response
  ): Promise<void> => {
    try {
      const { newPassword } =
        req.body ?? {};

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
        data: result,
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
