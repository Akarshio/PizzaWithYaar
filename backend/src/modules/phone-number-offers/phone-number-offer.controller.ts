import type { Response } from "express";
import mongoose from "mongoose";
import type { AuthenticatedCustomerRequest } from "../customers/customerAuth.middleware.js";
import { calculateOrder, type CreateOrderItemInput } from "../orders/order.service.js";
import { getCollectionContextsForItems } from "../featured-collections/featured-collection.service.js";
import { applyFeaturedCollectionPricing } from "../featured-collections/collection-order.service.js";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import { PhoneNumberOffer } from "./phone-number-offer.model.js";
import {
  createAdminPhoneNumberOffer,
  getAdminPhoneNumberOffer,
  listAdminPhoneNumberOffers,
  previewPhoneNumberOffer,
  toggleAdminPhoneNumberOffer,
  updateAdminPhoneNumberOffer,
  type PhoneNumberOfferAdminInput,
  PhoneNumberOfferDeviceRestrictionError,
} from "./phone-number-offer.service.js";
import type { PhoneNumberOfferFulfillment, PhoneNumberOfferTargetItem } from "./phone-number-offer.rules.js";
import { sendPhoneNumberOfferPush } from "./phone-number-offer.push.service.js";

const sendError = (res: Response, error: unknown, fallback: string) => {
  const message = error instanceof Error ? error.message : fallback;
  const deviceRestrictionError = error instanceof PhoneNumberOfferDeviceRestrictionError;
  const status = deviceRestrictionError ? 409 : /not found/i.test(message) ? 404 : /not authorized|owner/i.test(message) ? 403 : 400;
  res.status(status).json({
    success: false,
    ...(deviceRestrictionError ? { code: error.code } : {}),
    message,
  });
};

export const previewPhoneNumberOfferController = async (req: AuthenticatedCustomerRequest, res: Response) => {
  try {
    const customerId = req.customer?.id;
    const { outletId, fulfillmentType, items } = req.body ?? {};
    if (!customerId) throw new Error("Customer authentication required");
    if (!mongoose.isValidObjectId(String(outletId ?? ""))) throw new Error("Valid outlet is required");
    if (fulfillmentType !== "delivery" && fulfillmentType !== "takeaway") throw new Error("Invalid order type");
    if (!Array.isArray(items) || !items.length) {
      res.json({ success: true, data: { offer: null } });
      return;
    }

    const base = await calculateOrder(items as CreateOrderItemInput[], String(outletId), customerId, undefined, false);
    const contexts = await getCollectionContextsForItems(String(outletId), base.items.map((item) => String(item.itemId)));
    if (contexts.length) {
      const collection = await applyFeaturedCollectionPricing({
        outletId: String(outletId),
        baseItems: base.items,
        contexts,
        deliveryCharge: 0,
        rewardInputs: [],
      });
      // Existing Featured Collection compatibility is preserved conservatively:
      // an actually applicable collection promotion suppresses this separate offer.
      if (collection?.promotions?.length) {
        res.json({ success: true, data: { offer: null, blockedBy: "featured_collection" } });
        return;
      }
    }
    const result = await previewPhoneNumberOffer({
      customerId,
      outletId: String(outletId),
      fulfillmentType: fulfillmentType as PhoneNumberOfferFulfillment,
      subtotal: base.subtotal,
      items: base.couponTargetItems as PhoneNumberOfferTargetItem[],
      deviceIdentityHash: req.customer?.deviceIdentityHash ?? null,
    });
    res.json({ success: true, data: result ?? { offer: null } });
  } catch (error) {
    sendError(res, error, "Failed to evaluate Phone Number Offer");
  }
};

export const listAdminPhoneNumberOffersController = async (_req: AuthenticatedAdminRequest, res: Response) => {
  try { res.json({ success: true, data: await listAdminPhoneNumberOffers() }); }
  catch (error) { sendError(res, error, "Failed to load Phone Number Offers"); }
};
export const getAdminPhoneNumberOfferController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try { res.json({ success: true, data: await getAdminPhoneNumberOffer(String(req.params.id)) }); }
  catch (error) { sendError(res, error, "Failed to load Phone Number Offer"); }
};
export const createAdminPhoneNumberOfferController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    if (!req.admin?.id) throw new Error("Owner authentication required");
    const data = await createAdminPhoneNumberOffer(req.body as PhoneNumberOfferAdminInput, req.admin.id);
    res.status(201).json({ success: true, data });
  } catch (error) { sendError(res, error, "Failed to create Phone Number Offer"); }
};
export const updateAdminPhoneNumberOfferController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    if (!req.admin?.id) throw new Error("Owner authentication required");
    const data = await updateAdminPhoneNumberOffer(String(req.params.id), req.body as PhoneNumberOfferAdminInput, req.admin.id);
    res.json({ success: true, data });
  } catch (error) { sendError(res, error, "Failed to update Phone Number Offer"); }
};
export const toggleAdminPhoneNumberOfferController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const data = await toggleAdminPhoneNumberOffer(String(req.params.id), req.body?.active === true);
    res.json({ success: true, data });
  } catch (error) { sendError(res, error, "Failed to update Phone Number Offer status"); }
};
export const sendAdminPhoneNumberOfferPushController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const offer = await PhoneNumberOffer.findById(req.params.id);
    if (!offer) throw new Error("Phone Number Offer not found");
    const result = await sendPhoneNumberOfferPush(offer);
    res.json({ success: true, data: result });
  } catch (error) { sendError(res, error, "Failed to send Phone Number Offer push"); }
};
