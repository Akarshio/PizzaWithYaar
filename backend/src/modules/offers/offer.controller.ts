import {
  Request,
  Response,
} from "express";

import type {
  AuthenticatedAdminRequest,
} from "../admin/adminAuth.middleware.js";

import {
  createOffer,
  deleteOffer,
  getActiveOffers,
  getAllOffers,
  getOfferById,
  setOfferStatus,
  updateOffer,
} from "./offer.service.js";


// ============================================================
// ACTIVE OFFERS
//
// Public endpoint.
// Outlet is supplied explicitly because this endpoint is also
// used by customer / agent flows.
// ============================================================

export const getActiveOffersController =
  async (
    req: Request,
    res: Response
  ): Promise<void> => {

    try {

      const outletId =
        req.query.outletId;

      if (
        typeof outletId !==
          "string" ||
        !outletId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "outletId is required",
        });

        return;
      }

      const offers =
        await getActiveOffers(
          outletId.trim()
        );

      res.status(200).json({
        success: true,

        count:
          offers.length,

        data:
          offers,
      });

    } catch (error) {

      console.error(
        "Get active offers error:",
        error
      );

      res.status(400).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch active offers",
      });
    }
  };


// ============================================================
// ADMIN - GET ALL OFFERS
//
// OWNER:
//   no outletId -> all outlets
//   outletId -> selected outlet
//
// MANAGER:
//   always authenticated outlet
// ============================================================

export const getOffersController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response
  ): Promise<void> => {

    try {

      const requestedOutletId =
        typeof req.query.outletId ===
        "string"
          ? req.query.outletId.trim()
          : null;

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

        const offers =
          await getAllOffers(
            managerOutletId
          );

        res.status(200).json({
          success: true,
          count:
            offers.length,
          data:
            offers,
        });

        return;
      }

      // --------------------------------------------------------
      // OWNER
      // --------------------------------------------------------

      const offers =
        await getAllOffers(
          requestedOutletId ??
            undefined
        );

      res.status(200).json({
        success: true,
        count:
          offers.length,
        data:
          offers,
      });

    } catch (error) {

      console.error(
        "Get offers error:",
        error
      );

      res.status(500).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch offers",
      });
    }
  };


// ============================================================
// ADMIN - GET OFFER BY ID
// OWNER + MANAGER
// ============================================================

export const getOfferController =
  async (
    req: AuthenticatedAdminRequest &
      Request<{
        id: string;
      }>,
    res: Response
  ): Promise<void> => {

    try {

      const requestedOutletId =
        typeof req.query.outletId ===
        "string"
          ? req.query.outletId.trim()
          : null;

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

        const offer =
          await getOfferById(
            req.params.id,
            managerOutletId
          );

        res.status(200).json({
          success: true,
          data:
            offer,
        });

        return;
      }

      // --------------------------------------------------------
      // OWNER
      // --------------------------------------------------------

      const offer =
        await getOfferById(
          req.params.id,
          requestedOutletId ??
            undefined
        );

      res.status(200).json({
        success: true,
        data:
          offer,
      });

    } catch (error) {

      res.status(404).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Offer not found",
      });
    }
  };


// ============================================================
// ADMIN - CREATE OFFER
// OWNER ONLY
// ============================================================

export const createOfferController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response
  ): Promise<void> => {

    try {

      const {
        outletId,
        name,
        discountType,
        discountValue,
        minOrderValue,
        maxDiscount,
        startAt,
        endAt,
        selectedProducts,
        selectedCategories,
        excludedItems,
      } = req.body ?? {};

      if (
        typeof outletId !==
          "string" ||
        !outletId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "outletId is required",
        });

        return;
      }

      if (
        typeof name !==
          "string" ||
        !name.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Offer name is required",
        });

        return;
      }

      if (
        discountType !==
          "flat" &&
        discountType !==
          "percentage"
      ) {
        res.status(400).json({
          success: false,
          message:
            "Invalid discount type",
        });

        return;
      }

      const offer =
        await createOffer({
          outletId:
            outletId.trim(),

          name:
            name.trim(),

          discountType,

          discountValue,

          minOrderValue,

          maxDiscount,

          startAt:
            new Date(startAt),

          endAt:
            new Date(endAt),

          selectedProducts:
            Array.isArray(selectedProducts)
              ? selectedProducts
              : undefined,

          selectedCategories:
            Array.isArray(selectedCategories)
              ? selectedCategories
              : undefined,

          excludedItems:
            excludedItems &&
            typeof excludedItems === "object"
              ? {
                  products:
                    Array.isArray(excludedItems.products)
                      ? excludedItems.products
                      : undefined,
                  categories:
                    Array.isArray(excludedItems.categories)
                      ? excludedItems.categories
                      : undefined,
                }
              : undefined,
        });

      res.status(201).json({
        success: true,
        data:
          offer,
      });

    } catch (error) {

      console.error(
        "Create offer error:",
        error
      );

      res.status(400).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to create offer",
      });
    }
  };


// ============================================================
// ADMIN - UPDATE OFFER
// OWNER ONLY
// ============================================================

export const updateOfferController =
  async (
    req: AuthenticatedAdminRequest &
      Request<{
        id: string;
      }>,
    res: Response
  ): Promise<void> => {

    try {

      const {
        outletId,
      } = req.body ?? {};

      if (
        typeof outletId !==
          "string" ||
        !outletId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "outletId is required",
        });

        return;
      }

      const offer =
        await updateOffer(
          req.params.id,
          outletId.trim(),
          req.body
        );

      res.status(200).json({
        success: true,
        data:
          offer,
      });

    } catch (error) {

      res.status(400).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to update offer",
      });
    }
  };


// ============================================================
// ADMIN - ACTIVATE / DEACTIVATE
// OWNER ONLY
// ============================================================

export const toggleOfferController =
  async (
    req: AuthenticatedAdminRequest &
      Request<{
        id: string;
      }>,
    res: Response
  ): Promise<void> => {

    try {

      const {
        active,
        outletId,
      } = req.body ?? {};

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

      if (
        typeof outletId !==
          "string" ||
        !outletId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "outletId is required",
        });

        return;
      }

      const offer =
        await setOfferStatus(
          req.params.id,
          outletId.trim(),
          active
        );

      res.status(200).json({
        success: true,
        data:
          offer,
      });

    } catch (error) {

      res.status(404).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to update offer status",
      });
    }
  };


// ============================================================
// ADMIN - DELETE OFFER
// OWNER ONLY
// ============================================================

export const deleteOfferController =
  async (
    req: AuthenticatedAdminRequest &
      Request<{
        id: string;
      }>,
    res: Response
  ): Promise<void> => {

    try {

      const {
        outletId,
      } = req.body ?? {};

      if (
        typeof outletId !==
          "string" ||
        !outletId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "outletId is required",
        });

        return;
      }

      await deleteOffer(
        req.params.id,
        outletId.trim()
      );

      res.status(200).json({
        success: true,

        message:
          "Offer deleted successfully",
      });

    } catch (error) {

      res.status(404).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to delete offer",
      });
    }
  };