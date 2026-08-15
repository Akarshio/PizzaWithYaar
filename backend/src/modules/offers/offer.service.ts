import { Offer } from "./offer.model.js";


export interface CreateOfferInput {
  name: string;

  discountType: "flat" | "percentage";
  discountValue: number;

  minOrderValue: number;
  maxDiscount?: number;

  startAt: Date;
  endAt: Date;
}

export const createOffer = async (
  data: CreateOfferInput
) => {
  if (data.discountValue <= 0) {
    throw new Error("Discount value must be greater than 0");
  }

  if (data.minOrderValue < 0) {
    throw new Error("Minimum order value cannot be negative");
  }

  if (data.startAt >= data.endAt) {
    throw new Error("Start date must be before end date");
  }

  if (
    data.discountType === "percentage" &&
    data.discountValue > 100
  ) {
    throw new Error(
      "Percentage discount cannot be greater than 100"
    );
  }

  if (
    data.discountType === "percentage" &&
    data.maxDiscount !== undefined &&
    data.maxDiscount < 0
  ) {
    throw new Error("Maximum discount cannot be negative");
  }

  return await Offer.create(data);
};

export const getAllOffers = async () => {
  return await Offer.find().sort({
    createdAt: -1,
  });
};

export const getActiveOffers = async () => {
  const now = new Date();

  return await Offer.find({
    active: true,
    startAt: { $lte: now },
    endAt: { $gte: now },
  }).sort({
    createdAt: -1,
  });
};

export const getOfferById = async (
  offerId: string
) => {
  const offer = await Offer.findById(offerId);

  if (!offer) {
    throw new Error("Offer not found");
  }

  return offer;
};

export const updateOffer = async (
  offerId: string,
  data: Partial<CreateOfferInput>
) => {
  const offer = await Offer.findByIdAndUpdate(
    offerId,
    data,
    {
      new: true,
      runValidators: true,
    }
  );

  if (!offer) {
    throw new Error("Offer not found");
  }

  return offer;
};

export const setOfferStatus = async (
  offerId: string,
  active: boolean
) => {
  const offer = await Offer.findByIdAndUpdate(
    offerId,
    { active },
    {
      new: true,
      runValidators: true,
    }
  );

  if (!offer) {
    throw new Error("Offer not found");
  }

  return offer;
};

export const deleteOffer = async (
  offerId: string
) => {
  const offer = await Offer.findByIdAndDelete(offerId);

  if (!offer) {
    throw new Error("Offer not found");
  }

  return offer;
};

export const findApplicableOffer = async (
  subtotal: number
) => {
  const offers = await getActiveOffers();

  const applicableOffers = offers.filter(
    (offer) => subtotal >= offer.minOrderValue
  );

  if (applicableOffers.length === 0) {
    return null;
  }

  const offersWithDiscount = applicableOffers.map(
    (offer) => {
      let discount = 0;

      if (offer.discountType === "flat") {
        discount = offer.discountValue;
      }

      if (offer.discountType === "percentage") {
        discount =
          (subtotal * offer.discountValue) / 100;

        if (
          offer.maxDiscount !== undefined
        ) {
          discount = Math.min(
            discount,
            offer.maxDiscount
          );
        }
      }

      discount = Math.min(discount, subtotal);

      return {
        offer,
        discount,
      };
    }
  );

  offersWithDiscount.sort(
    (a, b) => b.discount - a.discount
  );

  return offersWithDiscount[0];
};