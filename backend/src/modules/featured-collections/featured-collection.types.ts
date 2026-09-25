import type mongoose from "mongoose";

export const COLLECTION_PROMOTION_TYPES = [
  "percentage",
  "flat",
  "bogo",
  "buy_x_get_y_free",
  "buy_x_get_y_discount",
  "second_item_percentage",
  "nth_item_free",
  "nth_item_percentage",
  "fixed_combo_price",
  "mix_match_fixed_price",
  "any_x_fixed_price",
  "free_addon",
  "discounted_addon",
  "spend_threshold_free_item",
  "spend_threshold_flat",
  "spend_threshold_percentage",
  "tiered_percentage",
  "tiered_flat",
  "quantity_percentage",
  "quantity_flat",
] as const;

export type CollectionPromotionType =
  (typeof COLLECTION_PROMOTION_TYPES)[number];

export type CollectionPromotionItemSelector = {
  itemId: string;
  variants?: string[];
};

export type CollectionPromotionRewardSelection = {
  mode:
    | "cheapest"
    | "most_expensive"
    | "same_product"
    | "specific_product"
    | "specific_variant";
  itemId?: string;
  variants?: string[];
  /** Legacy single-variant form kept for backward compatibility. */
  variant?: string;
};

export type CollectionPromotionCustomerEligibility = {
  audience?: "everyone" | "new_users" | "existing_users" | "returning_users";
  minimumOrderCount?: number;
  maximumOrderCount?: number;
};

export type CollectionPromotionUsageLimits = {
  perCustomer?: number;
  daily?: number;
  campaign?: number;
};

export type CollectionPromotionStacking = {
  blockCustomerCoupons?: boolean;
  allowFeaturedCollectionStacking?: boolean;
  allowOutletOffers?: boolean;
};

export type CollectionPromotionSchedule = {
  timezone: string;
  daysOfWeek: number[];
  timeWindows: { start: string; end: string }[];
};

export type CollectionPromotionTier = {
  threshold: number;
  discountType?: "flat" | "percentage";
  discountValue?: number;
  freeItemId?: string;
  freeQuantity?: number;
  rewardVariant?: string;
};

export type CollectionPromotionConfig = {
  discountValue?: number;
  minQuantity?: number;
  buyQuantity?: number;
  getQuantity?: number;
  getDiscountPercentage?: number;
  nth?: number;
  fixedPrice?: number;
  bundleQuantity?: number;
  thresholdAmount?: number;
  rewardItemId?: string;
  rewardQuantity?: number;
  rewardVariant?: string;
  addonIds?: string[];
  addonDiscountPercentage?: number;
  addonMaxQuantity?: number;
  addonTarget?: CollectionPromotionItemSelector;
  buyItems?: CollectionPromotionItemSelector[];
  getItems?: CollectionPromotionItemSelector[];
  eligibleItems?: CollectionPromotionItemSelector[];
  bundleItems?: CollectionPromotionItemSelector[];
  thresholdBasis?: "collection" | "eligible";
  maxApplicationsPerOrder?: number;
  maxDiscountAmount?: number;
  eligibility?: CollectionPromotionCustomerEligibility;
  limits?: CollectionPromotionUsageLimits;
  stacking?: CollectionPromotionStacking;
  priority?: number;
  rewardSelection?: CollectionPromotionRewardSelection;
  tiers?: CollectionPromotionTier[];
  schedule?: CollectionPromotionSchedule;
};

export interface CollectionPromotionInput {
  name: string;
  type: CollectionPromotionType;
  enabled?: boolean;
  startsAt?: string;
  endsAt?: string;
  config?: CollectionPromotionConfig;
}

export interface CollectionPublicPromotion {
  id: string;
  name: string;
  type: CollectionPromotionType;
  enabled: boolean;
  startsAt?: string;
  endsAt?: string;
  config: CollectionPromotionConfig;
  label: string;
}

export interface FeaturedCollectionProductPreview {
  _id: string;
  name: string;
  category: string;
  description?: string;
  imageUrl?: string;
  variants: {
    name: string;
    price: number;
    originalPrice: number;
    discountedPrice?: number | null;
  }[];
  addOns: unknown[];
  active: boolean;
}

export interface FeaturedCollectionPublic {
  id: string;
  outletId: string;
  name: string;
  description?: string;
  imageUrl?: string;
  displayOrder: number;
  showOnHome: boolean;
  active: boolean;
  promotion: CollectionPublicPromotion | null;
  products: FeaturedCollectionProductPreview[];
}

export interface FeaturedCollectionHomeResponse {
  enabled: boolean;
  title: string;
  subtitle: string;
  limit: number;
  collections: FeaturedCollectionPublic[];
}

export interface FeaturedCollectionMembership {
  itemId: string;
  collectionId: string;
  collectionName: string;
  promotion: CollectionPublicPromotion | null;
}

export type CollectionPricingLine = {
  sourceKey?: string;
  itemId: string;
  name?: string;
  category?: string;
  variant?: string;
  quantity: number;
  unitPrice: number;
  addons?: {
    addonId: string;
    price: number;
    quantity: number;
  }[];
  itemTotal: number;
};

export type CollectionPromotionRewardUnit = {
  sourceKey?: string;
  lineIndex?: number;
  itemId: string;
  variant?: string;
  quantity: number;
  unitPrice: number;
};

export type CollectionPromotionCalculation = {
  discount: number;
  label: string;
  rewardUnits?: CollectionPromotionRewardUnit[];
  rewardUnitsIncludedInDiscount?: boolean;
  configuredRewardSelectors?: CollectionPromotionItemSelector[];
  configuredRewardQuantity?: number;
  rewardDiscountPercentage?: number;
  freeItemId?: string;
  freeQuantity?: number;
  rewardVariant?: string;
  appliedTier?: number;
};

export type CollectionContext = {
  collectionId: string;
  collectionName: string;
  promotion: CollectionPublicPromotion;
  productIds: Set<string>;
  outletId: mongoose.Types.ObjectId;
};

export type FeaturedCollectionCartInputItem = {
  itemName: string;
  variant: string;
  quantity: number;
  addons?: {
    name: string;
    quantity?: number;
  }[];
};

export type FeaturedCollectionRewardItem = {
  itemId: string;
  itemName: string;
  category?: string;
  imageUrl?: string;
  variant: string;
  quantity: number;
  generatedQuantity?: number;
  existingCartQuantity?: number;
  discountPercentage?: number;
  originalUnitPrice: number;
  collectionId: string;
  promotionId: string;
  collectionName: string;
  promotionName: string;
  label: string;
};

export type FeaturedCollectionPromotionPreview = {
  collectionId: string;
  promotionId: string;
  collectionName: string;
  promotionName: string;
  type: CollectionPromotionType;
  label: string;
  discount: number;
  freeItemId?: string;
  freeQuantity?: number;
  rewardVariant?: string;
};

export type FeaturedCollectionCartPreview = {
  hasCollectionItems: boolean;
  couponLocked: boolean;
  subtotal: number;
  generatedRewardGross: number;
  collectionDiscount: number;
  payableSubtotal: number;
  promotions: FeaturedCollectionPromotionPreview[];
  rewardItems: FeaturedCollectionRewardItem[];
};
