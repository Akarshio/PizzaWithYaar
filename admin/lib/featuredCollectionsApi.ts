import {
  API_BASE_URL,
  getAdminSession,
  getAdminMenu,
  type MenuItem,
} from './api';

export type CollectionPromotionType =
  | 'percentage'
  | 'flat'
  | 'bogo'
  | 'buy_x_get_y_free'
  | 'buy_x_get_y_discount'
  | 'second_item_percentage'
  | 'nth_item_free'
  | 'nth_item_percentage'
  | 'fixed_combo_price'
  | 'mix_match_fixed_price'
  | 'any_x_fixed_price'
  | 'free_addon'
  | 'discounted_addon'
  | 'spend_threshold_free_item'
  | 'spend_threshold_flat'
  | 'spend_threshold_percentage'
  | 'tiered_percentage'
  | 'tiered_flat'
  | 'quantity_percentage'
  | 'quantity_flat';

export type CollectionPromotionItemSelector = {
  itemId: string;
  variants?: string[];
};

export type CollectionPromotionSchedule = {
  timezone: string;
  daysOfWeek: number[];
  timeWindows: Array<{ start: string; end: string }>;
};

export type CollectionPromotionCustomerEligibility = {
  audience?: 'everyone' | 'new_users' | 'existing_users' | 'returning_users';
  minimumOrderCount?: number;
  maximumOrderCount?: number;
};

export type CollectionPromotionConfig = Record<string, unknown> & {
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
  tiers?: Array<{
    threshold: number;
    discountType?: 'flat' | 'percentage';
    discountValue?: number;
    freeItemId?: string;
    freeQuantity?: number;
    rewardVariant?: string;
  }>;
  eligibleItems?: CollectionPromotionItemSelector[];
  buyItems?: CollectionPromotionItemSelector[];
  getItems?: CollectionPromotionItemSelector[];
  bundleItems?: CollectionPromotionItemSelector[];
  thresholdBasis?: 'eligible' | 'collection';
  maxApplicationsPerOrder?: number;
  maxDiscountAmount?: number;
  eligibility?: CollectionPromotionCustomerEligibility;
  limits?: { perCustomer?: number; daily?: number; campaign?: number };
  stacking?: { blockCustomerCoupons?: boolean; allowFeaturedCollectionStacking?: boolean; allowOutletOffers?: boolean };
  priority?: number;
  rewardSelection?: { mode: 'cheapest' | 'most_expensive' | 'same_product' | 'specific_product' | 'specific_variant'; itemId?: string; variants?: string[]; variant?: string };
  addonMaxQuantity?: number;
  addonTarget?: CollectionPromotionItemSelector;
  schedule?: CollectionPromotionSchedule;
};


export interface FeaturedCollectionCartPreview {
  hasCollectionItems: boolean;
  couponLocked: boolean;
  subtotal: number;
  collectionDiscount: number;
  payableSubtotal: number;
  promotions: Array<{
    collectionId: string;
    promotionId: string;
    collectionName: string;
    promotionName: string;
    type: CollectionPromotionType;
    label: string;
    discount: number;
  }>;
  rewardItems: Array<{
    itemId: string;
    itemName: string;
    variant: string;
    quantity: number;
    originalUnitPrice: number;
    label: string;
  }>;
}

export interface FeaturedCollectionPromotion {
  id: string;
  outletId: string;
  collectionId: string;
  name: string;
  type: CollectionPromotionType;
  enabled: boolean;
  startsAt?: string;
  endsAt?: string;
  config: CollectionPromotionConfig;
}

export interface FeaturedCollection {
  id: string;
  outletId: string;
  name: string;
  description?: string;
  imageUrl?: string;
  imageAssetKey?: string;
  displayOrder: number;
  showOnHome: boolean;
  active: boolean;
  productIds: string[];
  promotion: FeaturedCollectionPromotion | null;
}

export interface FeaturedCollectionInput {
  id: string;
  outletId?: string;
  name: string;
  description?: string;
  displayOrder?: number;
  showOnHome?: boolean;
  active?: boolean;
  productIds: string[];
  promotion?: {
    name: string;
    type: CollectionPromotionType;
    enabled?: boolean;
    startsAt?: string;
    endsAt?: string;
    config?: CollectionPromotionConfig;
  };
}

export interface FeaturedCollectionSettings {
  key: string;
  enabled: boolean;
  title: string;
  subtitle: string;
  homeLimit: number;
}

const parseJson = async (response: Response) => {
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) return response.json();
  const text = await response.text();
  return { success: false, message: text || `Request failed with status ${response.status}` };
};

const request = async <T>(
  path: string,
  init?: RequestInit,
): Promise<T> => {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      'X-Admin-Session': getAdminSession() ?? '',
    },
    cache: 'no-store',
  });

  const result = await parseJson(response);
  if (!result?.success) {
    throw new Error(result?.message ?? `Request failed with status ${response.status}`);
  }

  return result.data as T;
};


export interface FeaturedCollectionAdminAddOn {
  _id: string;
  outletId: string;
  name: string;
  prices: {
    regular?: number;
    medium?: number;
    big?: number;
  };
  active: boolean;
}

export const getFeaturedCollectionAddOns = (outletId: string) =>
  request<FeaturedCollectionAdminAddOn[]>(
    `/api/admin/addons?outletId=${encodeURIComponent(outletId)}`,
  );

export const getFeaturedCollections = (outletId: string) =>
  request<FeaturedCollection[]>(
    `/api/admin/featured-collections?outletId=${encodeURIComponent(outletId)}`,
  );

export const getFeaturedCollectionSettings = () =>
  request<FeaturedCollectionSettings>('/api/admin/featured-collections/settings');

export const updateFeaturedCollectionSettings = (
  data: Partial<Omit<FeaturedCollectionSettings, 'key'>>,
) =>
  request<FeaturedCollectionSettings>('/api/admin/featured-collections/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

export const createFeaturedCollection = (data: FeaturedCollectionInput) =>
  request<FeaturedCollection>('/api/admin/featured-collections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

export const updateFeaturedCollection = (
  id: string,
  data: Omit<Partial<FeaturedCollectionInput>, 'id' | 'outletId'>,
) =>
  request<FeaturedCollection>(
    `/api/admin/featured-collections/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );

export const deleteFeaturedCollection = (id: string) =>
  request<void>(
    `/api/admin/featured-collections/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );

export const createFeaturedCollectionImageUpload = (
  id: string,
  contentType: string,
) =>
  request<{ uploadUrl: string; assetKey: string; maxBytes: number }>(
    `/api/admin/featured-collections/${encodeURIComponent(id)}/image/presign`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contentType }),
    },
  );

export const commitFeaturedCollectionImageUpload = (
  id: string,
  assetKey: string,
) =>
  request<FeaturedCollection>(
    `/api/admin/featured-collections/${encodeURIComponent(id)}/image/commit`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetKey }),
    },
  );

export const uploadFeaturedCollectionImage = async (
  id: string,
  file: File,
) => {
  const presign = await createFeaturedCollectionImageUpload(id, file.type);

  if (file.size > presign.maxBytes) {
    throw new Error('Collection image must be 5 MB or smaller');
  }

  const uploadResponse = await fetch(presign.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });

  if (!uploadResponse.ok) {
    throw new Error('Failed to upload collection image');
  }

  return commitFeaturedCollectionImageUpload(id, presign.assetKey);
};

export const getFeaturedCollectionMenu = async (outletId: string): Promise<MenuItem[]> =>
  getAdminMenu(outletId);


export interface FeaturedCollectionAdminPromotionPreview {
  subtotal: number;
  discount: number;
  payableSubtotal: number;
  label: string;
  rewardUnits: Array<{ itemId: string; variant?: string; quantity: number; unitPrice: number }>;
  freeItemId?: string;
  freeQuantity?: number;
  rewardVariant?: string;
}

export const previewFeaturedCollectionPromotion = (
  outletId: string,
  promotion: NonNullable<FeaturedCollectionInput['promotion']>,
  items: Array<{ itemId: string; variant: string; quantity: number }>,
) =>
  request<FeaturedCollectionAdminPromotionPreview>('/api/admin/featured-collections/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ outletId, promotion, items }),
  });
