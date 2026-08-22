import { Request, Response } from "express";

import {
  getAllAddOns,
  getAddOnPrice,
} from "./addon.service.js";

const requireOutletId = (
  value: unknown
): string => {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    throw new Error(
      "Outlet ID is required"
    );
  }

  return value.trim();
};

export const getAddOns = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const outletId =
      requireOutletId(
        req.query.outletId
      );

    const addons =
      await getAllAddOns(
        outletId
      );

    res.status(200).json({
      success: true,
      count: addons.length,
      data: addons,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to fetch add-ons",
    });
  }
};

export const getAddOnPriceController =
  async (
    req: Request,
    res: Response
  ): Promise<void> => {
    try {
      const {
        addon,
        size,
        outletId,
      } = req.query;

      if (
        typeof addon !== "string" ||
        typeof size !== "string"
      ) {
        res.status(400).json({
          success: false,
          message:
            "Addon and size are required",
        });
        return;
      }

      const price =
        await getAddOnPrice(
          requireOutletId(
            outletId
          ),
          addon,
          size
        );

      res.status(200).json({
        success: true,
        addon,
        size,
        price,
      });
    } catch (error) {
      res.status(404).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Something went wrong",
      });
    }
  };
