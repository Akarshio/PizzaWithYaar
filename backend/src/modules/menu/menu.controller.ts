import {
  Request,
  Response,
} from "express";

import {
  getAllMenuItems,
  getAllMenuItemsAdmin,
  getItemPrice,
  createMenuItem,
  updateMenuItem,
  toggleMenuItemActive,

} from "./menu.service.js";


// ============================================================
// CUSTOMER / AGENT MENU
// ============================================================

export const getMenu = async (
  _req: Request,
  res: Response
): Promise<void> => {
  try {

    const menu =
      await getAllMenuItems();

    res.status(200).json({
      success: true,
      count: menu.length,
      data: menu,
    });

  } catch (error) {

    console.error(
      "Get menu error:",
      error
    );

    res.status(500).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to fetch menu",
    });
  }
};


// ============================================================
// ADMIN - GET ALL MENU
// ============================================================

export const getAdminMenu =
  async (
    _req: Request,
    res: Response
  ): Promise<void> => {

    try {

      const menu =
        await getAllMenuItemsAdmin();

      res.status(200).json({
        success: true,
        count: menu.length,
        data: menu,
      });

    } catch (error) {

      console.error(
        "Get admin menu error:",
        error
      );

      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch admin menu",
      });
    }
  };


// ============================================================
// GET PRICE
// ============================================================

export const getPrice = async (
  req: Request,
  res: Response
): Promise<void> => {

  try {

    const {
      item,
      size,
    } = req.query;


    if (
      typeof item !==
        "string" ||
      typeof size !==
        "string"
    ) {

      res.status(400).json({
        success: false,
        message:
          "Item and size are required",
      });

      return;
    }


    const price =
      await getItemPrice(
        item,
        size
      );


    res.status(200).json({
      success: true,
      item,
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


// ============================================================
// ADMIN - CREATE
// ============================================================

export const createMenuItemController =
  async (
    req: Request,
    res: Response
  ): Promise<void> => {

    try {

      const {
        name,
        category,
        description,
        variants,
        addOns,
        active,
      } = req.body;


      if (
        typeof name !==
          "string" ||
        !name.trim()
      ) {

        res.status(400).json({
          success: false,
          message:
            "Menu item name is required",
        });

        return;
      }


      if (
        typeof category !==
          "string" ||
        !category.trim()
      ) {

        res.status(400).json({
          success: false,
          message:
            "Category is required",
        });

        return;
      }


      if (
        variants !== undefined &&
        !Array.isArray(
          variants
        )
      ) {

        res.status(400).json({
          success: false,
          message:
            "Variants must be an array",
        });

        return;
      }


      if (
        addOns !== undefined &&
        !Array.isArray(
          addOns
        )
      ) {

        res.status(400).json({
          success: false,
          message:
            "Add-ons must be an array",
        });

        return;
      }


      const item =
        await createMenuItem({
          name,
          category,
          description,
          variants,
          addOns,
          active,
        });


      res.status(201).json({
        success: true,
        data: item,
      });

    } catch (error) {

      console.error(
        "Create menu item error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to create menu item",
      });
    }
  };


// ============================================================
// ADMIN - UPDATE
// ============================================================

export const updateMenuItemController =
  async (
    req: Request<{
      id: string;
    }>,
    res: Response
  ): Promise<void> => {

    try {

      const {
        id,
      } = req.params;


      const item =
        await updateMenuItem(
          id,
          req.body
        );


      res.status(200).json({
        success: true,
        data: item,
      });

    } catch (error) {

      console.error(
        "Update menu item error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to update menu item",
      });
    }
  };


// ============================================================
// ADMIN - ACTIVATE / DEACTIVATE
// ============================================================

export const toggleMenuItemController =
  async (
    req: Request<{
      id: string;
    }>,
    res: Response
  ): Promise<void> => {

    try {

      const {
        id,
      } = req.params;


      const {
        active,
      } = req.body;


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


      const item =
        await toggleMenuItemActive(
          id,
          active
        );


      res.status(200).json({
        success: true,
        data: item,
      });

    } catch (error) {

      console.error(
        "Toggle menu item error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to update menu status",
      });
    }
  };