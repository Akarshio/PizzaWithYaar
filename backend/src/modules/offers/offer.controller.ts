import { Request, Response } from "express";

import {
  createOffer,
  deleteOffer,
  getActiveOffers,
  getAllOffers,
  getOfferById,
  setOfferStatus,
  updateOffer,
} from "./offer.service.js";

export const createOfferController = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const {
      name,
      discountType,
      discountValue,
      minOrderValue,
      maxDiscount,
      startAt,
      endAt,
    } = req.body;

    const offer = await createOffer({
      name,
      discountType,
      discountValue,
      minOrderValue,
      maxDiscount,
      startAt: new Date(startAt),
      endAt: new Date(endAt),
    });

    res.status(201).json({
      success: true,
      data: offer,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to create offer",
    });
  }
};

export const getOffersController = async (
  _req: Request,
  res: Response
): Promise<void> => {
  try {
    const offers = await getAllOffers();

    res.status(200).json({
      success: true,
      count: offers.length,
      data: offers,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to fetch offers",
    });
  }
};

export const getActiveOffersController = async (
  _req: Request,
  res: Response
): Promise<void> => {
  try {
    const offers = await getActiveOffers();

    res.status(200).json({
      success: true,
      count: offers.length,
      data: offers,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to fetch active offers",
    });
  }
};

export const getOfferController = async (
  req: Request<{ id: string }>,
  res: Response
): Promise<void> => {
  try {
    const offer = await getOfferById(req.params.id);

    res.status(200).json({
      success: true,
      data: offer,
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

export const updateOfferController = async (
  req: Request<{ id: string }>,
  res: Response
): Promise<void> => {
  try {
    const offer = await updateOffer(
      req.params.id,
      req.body
    );

    res.status(200).json({
      success: true,
      data: offer,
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

export const toggleOfferController = async (
  req: Request<{ id: string }>,
  res: Response
): Promise<void> => {
  try {
    const { active } = req.body;

    if (typeof active !== "boolean") {
      res.status(400).json({
        success: false,
        message: "active must be boolean",
      });
      return;
    }

    const offer = await setOfferStatus(
      req.params.id,
      active
    );

    res.status(200).json({
      success: true,
      data: offer,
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
export const deleteOfferController = async (
  req: Request<{ id: string }>,
  res: Response
): Promise<void> => {
  try {
    await deleteOffer(req.params.id);

    res.status(200).json({
      success: true,
      message: "Offer deleted successfully",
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