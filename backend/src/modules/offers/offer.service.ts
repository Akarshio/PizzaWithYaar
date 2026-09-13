import mongoose from "mongoose";

import {
  Offer,
} from "./offer.model.js";


// ============================================================
// INPUT
// ============================================================

export interface CreateOfferInput {
  outletId:
    mongoose.Types.ObjectId |
    string;

  name: string;

  discountType:
    "flat" |
    "percentage";

  discountValue: number;

  minOrderValue: number;

  maxDiscount?: number;

  startAt: Date;

  endAt: Date;

  selectedProducts?: (mongoose.Types.ObjectId | string)[];

  selectedCategories?: string[];

  excludedItems?: {
    products?: (mongoose.Types.ObjectId | string)[];
    categories?: string[];
  };
}

export interface OfferCartItem {
  itemId: mongoose.Types.ObjectId | string;
  category?: string | null;
  itemTotal: number;
}


// ============================================================
// HELPERS
// ============================================================

const toObjectId = (
  outletId:
    mongoose.Types.ObjectId |
    string
): mongoose.Types.ObjectId => {

  if (
    outletId instanceof
    mongoose.Types.ObjectId
  ) {
    return outletId;
  }

  if (
    !mongoose.isValidObjectId(
      outletId
    )
  ) {
    throw new Error(
      "Invalid outlet ID"
    );
  }

  return new mongoose.Types.ObjectId(
    outletId
  );
};


// ============================================================
// CREATE OFFER
// OWNER
// ============================================================

export const createOffer =
  async (
    data: CreateOfferInput
  ) => {

    const outletId =
      toObjectId(
        data.outletId
      );

    if (
      !data.name ||
      !data.name.trim()
    ) {
      throw new Error(
        "Offer name is required"
      );
    }

    if (
      data.discountValue <= 0
    ) {
      throw new Error(
        "Discount value must be greater than 0"
      );
    }

    if (
      data.minOrderValue < 0
    ) {
      throw new Error(
        "Minimum order value cannot be negative"
      );
    }

    if (
      data.startAt >=
      data.endAt
    ) {
      throw new Error(
        "Start date must be before end date"
      );
    }

    if (
      data.discountType ===
        "percentage" &&
      data.discountValue > 100
    ) {
      throw new Error(
        "Percentage discount cannot be greater than 100"
      );
    }

    if (
      data.discountType ===
        "percentage" &&
      data.maxDiscount !==
        undefined &&
      data.maxDiscount < 0
    ) {
      throw new Error(
        "Maximum discount cannot be negative"
      );
    }

    return await Offer.create({
      ...data,

      outletId,

      name:
        data.name.trim(),
    });
  };


// ============================================================
// GET ALL OFFERS
//
// OWNER:
//   outletId omitted => all outlets
//   outletId provided => one outlet
//
// MANAGER:
//   controller will always pass authenticated outletId
// ============================================================

export const getAllOffers =
  async (
    outletId?:
      mongoose.Types.ObjectId |
      string
  ) => {

    const filter:
      Record<string, unknown> = {};

    if (outletId) {
      filter.outletId =
        toObjectId(
          outletId
        );
    }

    return await Offer.find(
      filter
    ).sort({
      createdAt: -1,
    });
  };


// ============================================================
// GET ACTIVE OFFERS
//
// Used by customer / agent.
// Explicit outlet is required.
// ============================================================

export const getActiveOffers =
  async (
    outletId:
      mongoose.Types.ObjectId |
      string
  ) => {

    if (!outletId) {
      throw new Error(
        "Outlet is required"
      );
    }

    const now =
      new Date();

    return await Offer.find({
      outletId:
        toObjectId(
          outletId
        ),

      active:
        true,

      startAt: {
        $lte: now,
      },

      endAt: {
        $gte: now,
      },
    }).sort({
      createdAt: -1,
    });
  };


// ============================================================
// GET ONE OFFER
//
// OWNER may optionally constrain by outlet.
// MANAGER must pass assigned outlet.
// ============================================================

export const getOfferById =
  async (
    offerId: string,
    outletId?:
      mongoose.Types.ObjectId |
      string
  ) => {

    if (
      !mongoose.isValidObjectId(
        offerId
      )
    ) {
      throw new Error(
        "Invalid offer ID"
      );
    }

    const filter: {
      _id: string;
      outletId?: mongoose.Types.ObjectId;
    } = {
      _id:
        offerId,
    };

    if (outletId) {
      filter.outletId =
        toObjectId(
          outletId
        );
    }

    const offer =
      await Offer.findOne(
        filter
      );

    if (!offer) {
      throw new Error(
        "Offer not found"
      );
    }

    return offer;
  };


// ============================================================
// UPDATE OFFER
// OWNER ONLY
// ============================================================

export const updateOffer =
  async (
    offerId: string,
    outletId:
      mongoose.Types.ObjectId |
      string,
    data:
      Partial<CreateOfferInput>
  ) => {

    const targetOutletId =
      toObjectId(
        outletId
      );

    if (
      !mongoose.isValidObjectId(
        offerId
      )
    ) {
      throw new Error(
        "Invalid offer ID"
      );
    }

    const updateData: Record<
      string,
      unknown
    > = {
      ...data,
    };

    // Never allow outlet reassignment
    // during an update.
    delete updateData.outletId;

    if (
      typeof updateData.name ===
      "string"
    ) {
      updateData.name =
        updateData.name.trim();
    }

    if (
      updateData.discountType ===
        "percentage" &&
      typeof updateData.discountValue ===
        "number" &&
      updateData.discountValue > 100
    ) {
      throw new Error(
        "Percentage discount cannot be greater than 100"
      );
    }

    if (
      updateData.startAt &&
      updateData.endAt
    ) {
      const start =
        new Date(
          updateData.startAt as Date
        );

      const end =
        new Date(
          updateData.endAt as Date
        );

      if (
        start >= end
      ) {
        throw new Error(
          "Start date must be before end date"
        );
      }

      updateData.startAt =
        start;

      updateData.endAt =
        end;
    }

    const offer =
      await Offer.findOneAndUpdate(
        {
          _id:
            offerId,

          outletId:
            targetOutletId,
        },

        {
          $set:
            updateData,
        },

        {
          new: true,

          runValidators:
            true,
        }
      );

    if (!offer) {
      throw new Error(
        "Offer not found in this outlet"
      );
    }

    return offer;
  };


// ============================================================
// SET OFFER STATUS
// OWNER ONLY
// ============================================================

export const setOfferStatus =
  async (
    offerId: string,
    outletId:
      mongoose.Types.ObjectId |
      string,
    active: boolean
  ) => {

    const offer =
      await Offer.findOneAndUpdate(
        {
          _id:
            offerId,

          outletId:
            toObjectId(
              outletId
            ),
        },

        {
          $set: {
            active,
          },
        },

        {
          new: true,

          runValidators:
            true,
        }
      );

    if (!offer) {
      throw new Error(
        "Offer not found in this outlet"
      );
    }

    return offer;
  };


// ============================================================
// DELETE OFFER
// OWNER ONLY
// ============================================================

export const deleteOffer =
  async (
    offerId: string,
    outletId:
      mongoose.Types.ObjectId |
      string
  ) => {

    const offer =
      await Offer.findOneAndDelete(
        {
          _id:
            offerId,

          outletId:
            toObjectId(
              outletId
            ),
        }
      );

    if (!offer) {
      throw new Error(
        "Offer not found in this outlet"
      );
    }

    return offer;
  };


// ============================================================
// OFFER TARGETING HELPERS
//
// Priority: EXCLUSION > SELECTION
//
// Legacy compatibility:
// If no cart items are supplied, the full subtotal remains the
// discount basis exactly as before.
// ============================================================

const normalizeCategory = (
  category?: string | null
): string =>
  typeof category === "string"
    ? category.trim().toLowerCase()
    : "";

const getOfferEligibleBasis = (
  offer: InstanceType<typeof Offer>,
  subtotal: number,
  items?: OfferCartItem[]
): number => {
  if (!items || items.length === 0) {
    return Math.max(0, subtotal);
  }

  const selectedProducts =
    new Set(
      (offer.selectedProducts ?? []).map(
        (id) => String(id)
      )
    );

  const selectedCategories =
    new Set(
      (offer.selectedCategories ?? [])
        .map(normalizeCategory)
        .filter(Boolean)
    );

  const excludedProducts =
    new Set(
      (offer.excludedItems?.products ?? []).map(
        (id) => String(id)
      )
    );

  const excludedCategories =
    new Set(
      (offer.excludedItems?.categories ?? [])
        .map(normalizeCategory)
        .filter(Boolean)
    );

  const hasSelection =
    selectedProducts.size > 0 ||
    selectedCategories.size > 0;

  return items.reduce(
    (basis, item) => {
      const itemId = String(item.itemId);
      const category = normalizeCategory(
        item.category
      );

      // EXCLUSION ALWAYS WINS.
      if (
        excludedProducts.has(itemId) ||
        (category &&
          excludedCategories.has(category))
      ) {
        return basis;
      }

      // Empty selection arrays mean ALL items are eligible.
      if (!hasSelection) {
        return basis + Math.max(0, item.itemTotal);
      }

      // With selection configured, product OR category match
      // makes this item eligible.
      const selected =
        selectedProducts.has(itemId) ||
        (category &&
          selectedCategories.has(category));

      return selected
        ? basis + Math.max(0, item.itemTotal)
        : basis;
    },
    0
  );
};


// ============================================================
// FIND APPLICABLE OFFER
//
// ORDER SERVICE USES THIS.
// OUTLET IS ALWAYS REQUIRED.
// ============================================================

export const findApplicableOffer =
  async (
    outletId:
      mongoose.Types.ObjectId |
      string,
    subtotal: number,
    items?: OfferCartItem[]
  ) => {

    const offers =
      await getActiveOffers(
        outletId
      );

    const applicableOffers =
      offers.filter(
        (offer) =>
          subtotal >=
          offer.minOrderValue
      );

    if (
      applicableOffers.length ===
      0
    ) {
      return null;
    }

    const offersWithDiscount =
      applicableOffers.map(
        (offer) => {

          const eligibleBasis =
            getOfferEligibleBasis(
              offer,
              subtotal,
              items
            );

          if (eligibleBasis <= 0) {
            return {
              offer,
              discount: 0,
            };
          }

          let discount = 0;

          if (
            offer.discountType ===
            "flat"
          ) {
            discount =
              offer.discountValue;
          }

          if (
            offer.discountType ===
            "percentage"
          ) {
            discount =
              (
                eligibleBasis *
                offer.discountValue
              ) / 100;

            if (
              offer.maxDiscount !==
              undefined
            ) {
              discount =
                Math.min(
                  discount,
                  offer.maxDiscount
                );
            }
          }

          discount =
            Math.min(
              discount,
              eligibleBasis
            );

          return {
            offer,
            discount,
          };
        }
      );

    offersWithDiscount.sort(
      (a, b) =>
        b.discount -
        a.discount
    );

    return (
      offersWithDiscount[0] ??
      null
    );
  };
