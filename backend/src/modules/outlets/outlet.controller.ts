import {
  Request,
  Response,
} from "express";

import {
  createOutlet,
  getAllOutlets,
  setOutletDeliveryStatus,
  setOutletDeliverySchedule,
  setOutletStatus,
  updateOutlet,
} from "./outlet.service.js";


// ============================================================
// CREATE OUTLET
// OWNER ONLY
// ============================================================

export const createOutletController =
  async (
    req: Request,
    res: Response
  ): Promise<void> => {

    try {

      const {
        code,
        name,
        isMain,
        location,
      } =
        req.body ?? {};

      // --------------------------------------------------------
      // BASIC VALIDATION
      // --------------------------------------------------------

      if (
        typeof code !==
          "string" ||
        typeof name !==
          "string"
      ) {
        res.status(400).json({
          success: false,
          message:
            "code and name are required",
        });

        return;
      }

      if (
        isMain !== undefined &&
        typeof isMain !== "boolean"
      ) {
        res.status(400).json({
          success: false,
          message: "isMain must be a boolean",
        });
        return;
      }

      // --------------------------------------------------------
      // LOCATION VALIDATION
      // --------------------------------------------------------

      if (
        location !==
          undefined &&
        location !==
          null &&
        (
          typeof location !==
          "object" ||
          Array.isArray(location)
        )
      ) {
        res.status(400).json({
          success: false,
          message:
            "location must be an object",
        });

        return;
      }

      const outlet =
        await createOutlet(
          code,
          name,
          location,
          isMain === true,
        );

      res.status(201).json({
        success: true,
        data:
          outlet,
      });

    } catch (error) {

      console.error(
        "Create outlet error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to create outlet",
      });
    }
  };


// ============================================================
// GET ALL OUTLETS
// OWNER ONLY
// ============================================================

export const getAllOutletsController =
  async (
    _req: Request,
    res: Response
  ): Promise<void> => {

    try {

      const outlets =
        await getAllOutlets();

      res.status(200).json({
        success: true,

        count:
          outlets.length,

        data:
          outlets,
      });

    } catch (error) {

      console.error(
        "Get outlets error:",
        error
      );

      res.status(500).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch outlets",
      });
    }
  };


// ============================================================
// UPDATE OUTLET
// OWNER ONLY
// ============================================================

export const updateOutletController =
  async (
    req: Request<{
      id: string;
    }>,
    res: Response
  ): Promise<void> => {

    try {

      const {
        id,
      } =
        req.params;

      if (
        typeof id !==
          "string" ||
        !id.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Outlet ID is required",
        });

        return;
      }

      const {
        code,
        name,
        isMain,
        location,
      } =
        req.body ?? {};

      if (
        isMain !== undefined &&
        typeof isMain !== "boolean"
      ) {
        res.status(400).json({
          success: false,
          message: "isMain must be a boolean",
        });
        return;
      }

      if (
        code !== undefined &&
        typeof code !==
          "string"
      ) {
        res.status(400).json({
          success: false,
          message:
            "code must be a string",
        });

        return;
      }

      if (
        name !== undefined &&
        typeof name !==
          "string"
      ) {
        res.status(400).json({
          success: false,
          message:
            "name must be a string",
        });

        return;
      }

      if (
        location !==
          undefined &&
        location !==
          null &&
        (
          typeof location !==
          "object" ||
          Array.isArray(location)
        )
      ) {
        res.status(400).json({
          success: false,
          message:
            "location must be an object",
        });

        return;
      }

      const outlet =
        await updateOutlet(
          id.trim(),
          {
            code,
            name,
            isMain,
            location,
          }
        );

      res.status(200).json({
        success: true,

        data:
          outlet,
      });

    } catch (error) {

      console.error(
        "Update outlet error:",
        error
      );

      res.status(400).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to update outlet",
      });
    }
  };


// ============================================================
// UPDATE DELIVERY SCHEDULE
// OWNER ONLY
// ============================================================

export const updateOutletDeliveryScheduleController =
  async (
    req: Request<{ id: string }>,
    res: Response,
  ): Promise<void> => {
    try {
      const { id } = req.params;
      const { deliverySchedule } = req.body ?? {};

      if (
        typeof id !== "string" ||
        !id.trim()
      ) {
        res.status(400).json({
          success: false,
          message: "Outlet ID is required",
        });
        return;
      }

      const outlet =
        await setOutletDeliverySchedule(
          id.trim(),
          deliverySchedule,
        );

      res.status(200).json({
        success: true,
        data: outlet,
      });
    } catch (error) {
      console.error(
        "Update outlet delivery schedule error:",
        error,
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to update delivery schedule",
      });
    }
  };

// ============================================================
// UPDATE OUTLET STATUS
// OWNER ONLY
// ============================================================

export const updateOutletStatusController =
  async (
    req: Request<{
      id: string;
    }>,
    res: Response
  ): Promise<void> => {

    try {

      const {
        id,
      } =
        req.params;

      const {
        active,
      } =
        req.body ?? {};

      if (
        typeof active !==
        "boolean"
      ) {
        res.status(400).json({
          success: false,
          message:
            "active must be boolean",
        });

        return;
      }

      const outlet =
        await setOutletStatus(
          id,
          active
        );

      res.status(200).json({
        success: true,

        data:
          outlet,
      });

    } catch (error) {

      console.error(
        "Update outlet status error:",
        error
      );

      res.status(400).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to update outlet status",
      });
    }
  };

// ============================================================
// UPDATE OUTLET DELIVERY STATUS
// OWNER ONLY
// ============================================================

export const updateOutletDeliveryStatusController =
  async (
    req: Request<{
      id: string;
    }>,
    res: Response
  ): Promise<void> => {

    try {

      const {
        id,
      } =
        req.params;

      const {
        deliveryEnabled,
      } =
        req.body ?? {};

      if (
        typeof deliveryEnabled !==
        "boolean"
      ) {
        res.status(400).json({
          success: false,
          message:
            "deliveryEnabled must be boolean",
        });

        return;
      }

      const outlet =
        await setOutletDeliveryStatus(
          id,
          deliveryEnabled
        );

      res.status(200).json({
        success: true,
        data:
          outlet,
      });

    } catch (error) {

      console.error(
        "Update outlet delivery status error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to update outlet delivery status",
      });
    }
  };