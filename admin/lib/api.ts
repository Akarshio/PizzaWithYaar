
// API BASE URL
// ============================================================

export const API_BASE_URL =
  "/api/backend";


// ============================================================
// ADMIN SESSION
// ============================================================

export const ADMIN_SESSION_STORAGE_KEY =
  "pwy_admin_session";

const getAdminSessionHeaders =
  (): Record<string, string> => {
    if (
      typeof window ===
      "undefined"
    ) {
      return {};
    }

    const sessionId =
      window.sessionStorage.getItem(
        ADMIN_SESSION_STORAGE_KEY
      );

    if (!sessionId) {
      return {};
    }

    return {
      "X-Admin-Session":
        sessionId,
    };
  };


export const getAdminSession =
  (): string | null => {
    if (
      typeof window ===
      "undefined"
    ) {
      return null;
    }

    return window.sessionStorage.getItem(
      ADMIN_SESSION_STORAGE_KEY
    );
  };


export const setAdminSession =
  (
    sessionId: string
  ): void => {
    if (
      typeof window ===
      "undefined"
    ) {
      return;
    }

    window.sessionStorage.setItem(
      ADMIN_SESSION_STORAGE_KEY,
      sessionId
    );
  };


export const clearAdminSession =
  (): void => {
    if (
      typeof window ===
      "undefined"
    ) {
      return;
    }

    window.sessionStorage.removeItem(
      ADMIN_SESSION_STORAGE_KEY
    );
  };


// ============================================================
// COMMON HELPERS
// ============================================================

const parseJson = async (
  response: Response
) => {
  const contentType =
    response.headers.get(
      "content-type"
    ) ?? "";

  if (
    contentType.includes(
      "application/json"
    )
  ) {
    return await response.json();
  }

  const text =
    await response.text();

  return {
    success: false,
    message:
      text ||
      `Request failed with status ${response.status}`,
  };
};


const requireSuccess = (
  result: any,
  fallbackMessage: string
) => {
  if (!result?.success) {
    throw new Error(
      result?.message ??
        fallbackMessage
    );
  }

  return result;
};


const buildQuery = (
  params: Record<
    string,
    string |
      number |
      undefined |
      null
  >
): string => {
  const searchParams =
    new URLSearchParams();

  for (
    const [key, value] of
    Object.entries(params)
  ) {
    if (
      value !== undefined &&
      value !== null &&
      String(value).trim()
    ) {
      searchParams.set(
        key,
        String(value)
      );
    }
  }

  const query =
    searchParams.toString();

  return query
    ? `?${query}`
    : "";
};


// ============================================================
// OUTLET TYPES
// ============================================================

export interface Outlet {
  _id: string;
  code: string;
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateOutletInput {
  code: string;
  name: string;
}


// ============================================================
// OUTLET API
// OWNER ONLY
// ============================================================

export const getOutlets =
  async (): Promise<Outlet[]> => {
    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/outlets`,
        {
          method: "GET",
          headers:
            getAdminSessionHeaders(),
          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch outlets"
    );

    if (
      !Array.isArray(
        result.data
      )
    ) {
      throw new Error(
        "Invalid outlets response"
      );
    }

    return result.data;
  };


export const createOutlet =
  async (
    data: CreateOutletInput
  ): Promise<Outlet> => {
    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/outlets`,
        {
          method: "POST",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify(
            data
          ),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to create outlet"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid create outlet response"
      );
    }

    return result.data;
  };


export type OutletCodRestrictionStatus =
  | "scheduled"
  | "active"
  | "expired"
  | "manually_deactivated";

export interface OutletCodRestrictionRecord {
  id: string;
  outletId: string;
  outletName: string;
  outletCode: string;
  outletActive: boolean;
  enabled: boolean;
  status: OutletCodRestrictionStatus;
  startAt: string;
  endAt: string;
  reason: string;
  createdBy: string | null;
  updatedBy: string | null;
  manuallyDeactivatedAt: string | null;
  manuallyDeactivatedBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OutletCodRestrictionInput {
  startAt: string;
  endAt: string;
  reason?: string;
}

const OUTLET_COD_RESTRICTIONS_URL =
  `${API_BASE_URL}/api/admin/outlet-cod-restrictions`;

export const getOutletCodRestrictions = async (
  outletId?: string,
): Promise<OutletCodRestrictionRecord[]> => {
  const response = await fetch(
    `${OUTLET_COD_RESTRICTIONS_URL}${buildQuery({ outletId })}`,
    {
      method: "GET",
      headers: getAdminSessionHeaders(),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to fetch outlet COD restrictions");
  if (!Array.isArray(result.data)) {
    throw new Error("Invalid outlet COD restrictions response");
  }
  return result.data as OutletCodRestrictionRecord[];
};

export const createOutletCodRestriction = async (
  outletId: string,
  data: OutletCodRestrictionInput,
): Promise<OutletCodRestrictionRecord> => {
  const response = await fetch(
    `${OUTLET_COD_RESTRICTIONS_URL}/${encodeURIComponent(outletId)}`,
    {
      method: "POST",
      headers: {
        ...getAdminSessionHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to create outlet COD restriction");
  if (!result.data) throw new Error("Invalid outlet COD restriction response");
  return result.data as OutletCodRestrictionRecord;
};

export const updateOutletCodRestriction = async (
  outletId: string,
  restrictionId: string,
  data: OutletCodRestrictionInput,
): Promise<OutletCodRestrictionRecord> => {
  const response = await fetch(
    `${OUTLET_COD_RESTRICTIONS_URL}/${encodeURIComponent(outletId)}/${encodeURIComponent(restrictionId)}`,
    {
      method: "PATCH",
      headers: {
        ...getAdminSessionHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to update outlet COD restriction");
  if (!result.data) throw new Error("Invalid outlet COD restriction response");
  return result.data as OutletCodRestrictionRecord;
};

export const deactivateOutletCodRestriction = async (
  outletId: string,
  restrictionId: string,
): Promise<OutletCodRestrictionRecord> => {
  const response = await fetch(
    `${OUTLET_COD_RESTRICTIONS_URL}/${encodeURIComponent(outletId)}/${encodeURIComponent(restrictionId)}/deactivate`,
    {
      method: "PATCH",
      headers: getAdminSessionHeaders(),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to deactivate outlet COD restriction");
  if (!result.data) throw new Error("Invalid outlet COD restriction response");
  return result.data as OutletCodRestrictionRecord;
};


export const updateOutletStatus =
  async (
    id: string,
    active: boolean
  ): Promise<Outlet> => {
    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/outlets/${encodeURIComponent(
          id
        )}/status`,
        {
          method: "PATCH",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            active,
          }),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to update outlet status"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid outlet status response"
      );
    }

    return result.data;
  };


// ============================================================
// ORDER TYPES
// ============================================================

export interface OrderItem {
  itemId: string;
  name: string;
  variant: string;
  quantity: number;
  unitPrice: number;

  addons: {
    addonId: string;
    name: string;
    price: number;
    quantity: number;
  }[];

  itemTotal: number;
}


export interface Order {
  _id: string;
  orderId: string;
  outletId?: string;

  items: OrderItem[];

  subtotal: number;

  offer?: {
    offerId: string;
    name: string;

    discountType:
      | "flat"
      | "percentage";

    discountValue: number;
  } | null;

  discount: number;
  total: number;

  paymentMethod:
    | "upi"
    | "cash"
    | "pending";

  paymentStatus:
    | "pending"
    | "paid"
    | "failed";

  orderStatus:
    | "pending"
    | "confirmed"
    | "preparing"
    | "ready"
    | "delivery"
    | "completed"
    | "cancelled";

  acceptedBy?: string | null;
  acceptedAt?: string | null;
  completedAt?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;

  createdAt: string;
  updatedAt: string;
}


export type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "ready"
  | "delivery"
  | "completed"
  | "cancelled";


// ============================================================
// ADMIN ORDERS
//
// OWNER:
//   optional outletId
//
// MANAGER:
//   backend forces assigned outlet
// ============================================================

export interface OrderHistoryPage {
  items: Order[];
  pageSize: number;
  hasMore: boolean;
  nextCursor: string | null;
}

export interface AdminOrderSummary {
  todayOrders: number;
  todayRevenue: number;
  paidOrders: number;
  pendingOrders: number;
  liveOrders: number;
  incomingOrders: number;
}

export const getOrders = async (outletId?: string): Promise<Order[]> => {
  const query = buildQuery({ outletId });
  const response = await fetch(`${API_BASE_URL}/api/orders/admin/live${query}`, {
    method: "GET",
    headers: getAdminSessionHeaders(),
    cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to fetch live orders");
  if (!Array.isArray(result.data)) throw new Error("Invalid live orders response");
  return result.data;
};

export const getOrderHistory = async (args: {
  outletId?: string;
  status: "all" | "completed" | "cancelled";
  date: string;
  cursor?: string | null;
  limit?: number;
}): Promise<OrderHistoryPage> => {
  const query = buildQuery({
    outletId: args.outletId,
    status: args.status,
    date: args.date,
    cursor: args.cursor ?? undefined,
    limit: args.limit ?? 25,
  });
  const response = await fetch(`${API_BASE_URL}/api/orders/admin/history${query}`, {
    method: "GET",
    headers: getAdminSessionHeaders(),
    cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to fetch order history");
  if (!result.data || !Array.isArray(result.data.items)) throw new Error("Invalid order history response");
  return result.data as OrderHistoryPage;
};

export const getAdminOrderSummary = async (outletId?: string): Promise<AdminOrderSummary> => {
  const query = buildQuery({ outletId });
  const response = await fetch(`${API_BASE_URL}/api/orders/admin/summary${query}`, {
    method: "GET",
    headers: getAdminSessionHeaders(),
    cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to fetch order summary");
  if (!result.data) throw new Error("Invalid order summary response");
  return result.data as AdminOrderSummary;
};


export const acceptOrder =
  async (
    orderId: string,
    outletId?: string,
  ): Promise<Order> => {
    const response = await fetch(
      `${API_BASE_URL}/api/orders/admin/${encodeURIComponent(orderId)}/accept`,
      {
        method: "POST",
        headers: {
          ...getAdminSessionHeaders(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          outletId ? { outletId } : {},
        ),
        cache: "no-store",
      },
    );

    const result = await parseJson(response);
    requireSuccess(result, "Failed to accept order");

    if (!result.data) {
      throw new Error("Invalid accept order response");
    }

    return result.data as Order;
  };


export const cancelOrder =
  async (
    orderId: string,
    outletId: string,
    reason?: string,
  ): Promise<Order> => {
    const response = await fetch(
      `${API_BASE_URL}/api/orders/admin/${encodeURIComponent(orderId)}/cancel`,
      {
        method: "POST",
        headers: {
          ...getAdminSessionHeaders(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          outletId,
          ...(reason ? { reason } : {}),
        }),
        cache: "no-store",
      },
    );

    const result = await parseJson(response);
    requireSuccess(result, "Failed to cancel order");

    if (!result.data) {
      throw new Error("Invalid cancel order response");
    }

    return result.data as Order;
  };


export const updateOrderStatus =
  async (
    orderId: string,
    status: OrderStatus,
    outletId?: string
  ): Promise<Order> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/orders/admin/${encodeURIComponent(
          orderId
        )}/status`,
        {
          method: "PATCH",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            status,
            ...(outletId
              ? {
                  outletId,
                }
              : {}),
          }),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to update order status"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid order status response"
      );
    }

    return result.data;
  };


// ============================================================
// MENU TYPES
// ============================================================

export interface MenuVariant {
  name: string;
  price: number;
  active?: boolean;
}


export interface MenuAddOn {
  name: string;
  active?: boolean;

  prices: {
    regular?: number;
    medium?: number;
    big?: number;
  };
}


export interface MenuItem {
  _id: string;

  outletId?: string;
  globalProductKey?: string | null;

  name: string;
  category: string;
  description?: string;

  variants: MenuVariant[];

  addOns: MenuAddOn[];

  active: boolean;

  createdAt: string;
  updatedAt: string;
}


export interface CreateMenuItemInput {
  outletId: string;
  globalProductKey?: string | null;

  name: string;
  category: string;
  description?: string;

  variants: MenuVariant[];

  addOns: MenuAddOn[];

  active: boolean;
}

export interface MenuCategory {
  _id: string;
  name: string;
  active: boolean;
  itemCount: number;
}


// ============================================================
// ADMIN MENU
// ============================================================

export const getAdminMenu =
  async (
    outletId?: string
  ): Promise<MenuItem[]> => {

    const query =
      buildQuery({
        outletId,
      });

    const response =
      await fetch(
        `${API_BASE_URL}/api/menu/admin${query}`,
        {
          method: "GET",

          headers:
            getAdminSessionHeaders(),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch menu"
    );

    if (
      !Array.isArray(
        result.data
      )
    ) {
      throw new Error(
        "Invalid menu response"
      );
    }

    return result.data;
  };


// ============================================================
// CREATE MENU ITEM
// OWNER ONLY
// ============================================================

export const createMenuItem =
  async (
    data: CreateMenuItemInput
  ): Promise<MenuItem> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/menu`,
        {
          method: "POST",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify(
            data
          ),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to create menu item"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid create menu response"
      );
    }

    return result.data;
  };


// ============================================================
// UPDATE MENU ITEM
// OWNER ONLY
// ============================================================

export const updateMenuItem =
  async (
    id: string,
    data: Partial<
      CreateMenuItemInput
    >
  ): Promise<MenuItem> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/menu/${encodeURIComponent(
          id
        )}`,
        {
          method: "PATCH",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify(
            data
          ),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to update menu item"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid update menu response"
      );
    }

    return result.data;
  };


export type GlobalProductCoverageEntryStatus =
  | "MAPPED"
  | "CONFIRMED_NOT_SOLD"
  | "MISSING_MAPPING"
  | "KEY_MISMATCH"
  | "AMBIGUOUS_MAPPING"
  | "INACTIVE_MAPPING"
  | "MAPPING_CONFLICT"
  | "STALE_TARGET_KEY"
  | "NO_ACTIVE_OUTLETS";

export interface GlobalProductCoverageEntry {
  globalProductKey: string;
  outletId: string;
  outletName: string;
  status: GlobalProductCoverageEntryStatus;
  menuItemIds?: string[];
  candidateMenuItemIds?: string[];
  remappableCandidateMenuItemIds?: string[];
  menuItemNames?: string[];
  currentKeys?: Array<string | null>;
  manualResolution: string;
}

export interface GlobalProductCoverageReport {
  code: string;
  scope: "all_outlets";
  targetKeys: string[];
  checkedOutletCount: number;
  entries: GlobalProductCoverageEntry[];
  issues: GlobalProductCoverageEntry[];
}

/** Loads the persisted coupon's cross-outlet coverage using the backend report service. */
export const getGlobalProductCoverageReport = async (couponId: string): Promise<GlobalProductCoverageReport> => {
  const response = await fetch(
    `${API_BASE_URL}/api/menu/global-product-coverage/${encodeURIComponent(couponId)}`,
    {
      method: "GET",
      headers: getAdminSessionHeaders(),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to load global product mapping coverage");
  if (!result.data || !Array.isArray(result.data.entries) || !Array.isArray(result.data.issues)) {
    throw new Error("Invalid global product coverage response");
  }
  return result.data as GlobalProductCoverageReport;
};

export interface GlobalProductNotSoldInput {
  outletId: string;
  globalProductKey: string;
  reason: string;
}

/** Owner-only confirmation that a global product is intentionally not sold at one outlet. */
export const confirmGlobalProductNotSold = async (data: GlobalProductNotSoldInput): Promise<unknown> => {
  const response = await fetch(`${API_BASE_URL}/api/menu/global-product-coverage/not-sold`, {
    method: "POST",
    headers: {
      ...getAdminSessionHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to confirm product is not sold at this outlet");
  return result.data;
};

/** Owner-only removal of an old not-sold confirmation; audit history is retained as reopened. */
export const reopenGlobalProductCoverage = async (data: GlobalProductNotSoldInput): Promise<unknown> => {
  const response = await fetch(`${API_BASE_URL}/api/menu/global-product-coverage/not-sold`, {
    method: "DELETE",
    headers: {
      ...getAdminSessionHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to reopen global product mapping");
  return result.data;
};

export interface RemapGlobalProductKeyInput {
  outletId: string;
  menuItemId: string;
  newGlobalProductKey: string;
  confirmPreviousKeyNotSold: true;
  reason: string;
}

/** Owner-only audited operation; requires the Staging per-outlet unique key index. */
export const remapGlobalProductKey = async (data: RemapGlobalProductKeyInput): Promise<unknown> => {
  const response = await fetch(`${API_BASE_URL}/api/menu/global-product-coverage/remap`, {
    method: "POST",
    headers: {
      ...getAdminSessionHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to remap global product key");
  return result.data;
};

// ============================================================
// TOGGLE MENU ITEM
// OWNER + MANAGER
// ============================================================

export const toggleMenuItem =
  async (
    id: string,
    active: boolean,
    outletId?: string
  ): Promise<MenuItem> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/menu/${encodeURIComponent(
          id
        )}/active`,
        {
          method: "PATCH",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            active,

            ...(outletId
              ? {
                  outletId,
                }
              : {}),
          }),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to update menu status"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid menu status response"
      );
    }

    return result.data;
  };


// ============================================================
// OFFER TYPES
// ============================================================

export type DiscountType =
  | "flat"
  | "percentage";


export interface Offer {
  _id: string;

  outletId?: string;

  name: string;

  discountType:
    | "flat"
    | "percentage";

  discountValue: number;

  minOrderValue: number;

  maxDiscount?: number;

  startAt: string;
  endAt: string;

  active: boolean;

  selectedProducts: string[];
  selectedCategories: string[];
  excludedItems: {
    products: string[];
    categories: string[];
  };

  createdAt: string;
  updatedAt: string;
}


export interface CreateOfferInput {
  outletId: string;

  name: string;

  discountType:
    | "flat"
    | "percentage";

  discountValue: number;

  minOrderValue: number;

  maxDiscount?: number;

  startAt: string;
  endAt: string;

  selectedProducts?: string[];
  selectedCategories?: string[];
  excludedItems?: {
    products?: string[];
    categories?: string[];
  };
}


// ============================================================
// GET OFFERS
// OWNER:
//   optional outletId
//
// MANAGER:
//   backend forces assigned outlet
// ============================================================

export const getOffers =
  async (
    outletId?: string
  ): Promise<Offer[]> => {

    const query =
      buildQuery({
        outletId,
      });

    const response =
      await fetch(
        `${API_BASE_URL}/api/offers${query}`,
        {
          method: "GET",

          headers:
            getAdminSessionHeaders(),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch offers"
    );

    if (
      !Array.isArray(
        result.data
      )
    ) {
      throw new Error(
        "Invalid offers response"
      );
    }

    return result.data;
  };


// ============================================================
// CREATE OFFER
// OWNER ONLY
// ============================================================

export const createOffer =
  async (
    data: CreateOfferInput
  ): Promise<Offer> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/offers`,
        {
          method: "POST",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify(
            data
          ),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to create offer"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid create offer response"
      );
    }

    return result.data;
  };


// ============================================================
// UPDATE OFFER
// OWNER ONLY
// ============================================================

export const updateOffer =
  async (
    id: string,
    data: Partial<
      CreateOfferInput
    >
  ): Promise<Offer> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/offers/${encodeURIComponent(
          id
        )}`,
        {
          method: "PATCH",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify(
            data
          ),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to update offer"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid update offer response"
      );
    }

    return result.data;
  };


// ============================================================
// TOGGLE OFFER
// OWNER ONLY
// ============================================================

export const toggleOffer =
  async (
    id: string,
    active: boolean,
    outletId: string
  ): Promise<Offer> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/offers/${encodeURIComponent(
          id
        )}/status`,
        {
          method: "PATCH",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            active,
            outletId,
          }),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to update offer status"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid offer status response"
      );
    }

    return result.data;
  };


// ============================================================
// DELETE OFFER
// OWNER ONLY
// ============================================================

export const deleteOffer =
  async (
    id: string,
    outletId: string
  ): Promise<void> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/offers/${encodeURIComponent(
          id
        )}`,
        {
          method: "DELETE",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            outletId,
          }),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to delete offer"
    );
  };


// ============================================================
// CUSTOMER COUPONS
// ============================================================

export type CustomerCouponType =
  | "new_user"
  | "normal";

export type CustomerCouponDiscountType =
  | "flat"
  | "percentage";

export interface CustomerCoupon {
  id: string;
  /** Shared campaign identity; identical only when configs share campaign-level limits. */
  campaignId?: string;
  /** Canonical persisted usage shared by all configurations in this campaign. */
  campaignUsedCount?: number | null;
  /** Strictest configured campaign-level usage cap, or null when unlimited/unknown. */
  campaignUsageLimit?: number | null;
  /** False when the aggregate counter or campaign limit configuration needs reconciliation. */
  campaignUsageReconciled?: boolean;
  code: string;
  name: string;

  type: CustomerCouponType;

  outletId?: string | null;
  scope?: "specific_outlet" | "all_outlets";
  /** True only for pre-scope global coupons that retain legacy product-ID targeting. */
  legacyGlobal?: boolean;
  outletName?: string | null;

  discountType:
    CustomerCouponDiscountType;

  discountValue: number;
  minOrderValue: number;

  maxDiscount?: number | null;

  startAt: string;
  endAt: string;

  active: boolean;
  showInCouponList: boolean;
  pushNotificationEnabled: boolean;
  pushNotificationTitle?: string | null;
  pushNotificationBody?: string | null;

  totalUsageLimit?: number | null;

  usedCount: number;

  perCustomerLimit: number;

  restoresOnCancellation: boolean;

  selectedProducts?: string[];
  selectedProductKeys?: string[];
  excludedProductKeys?: string[];

  selectedCategories?: string[];

  excludedItems?: {
    products?: string[];
    categories?: string[];
  };

  createdAt: string;
  updatedAt: string;
}

export interface CreateCustomerCouponInput {
  scope?: "specific_outlet" | "all_outlets";
  /** Optional existing same-code campaign to share aggregate usage across outlets. */
  campaignId?: string;
  /** Explicitly start an independent campaign even if the same code already exists. */
  separateCampaign?: boolean;
  code: string;
  name: string;

  type: CustomerCouponType;

  outletId?: string | null;

  discountType:
    CustomerCouponDiscountType;

  discountValue: number;
  minOrderValue: number;

  maxDiscount?: number | null;

  startAt: string;
  endAt: string;

  totalUsageLimit?: number | null;

  perCustomerLimit?: number;

  active?: boolean;
  showInCouponList?: boolean;

  pushNotificationEnabled?: boolean;
  pushNotificationTitle?: string | null;
  pushNotificationBody?: string | null;

  restoresOnCancellation?: boolean;

  selectedProducts?: string[];
  selectedProductKeys?: string[];
  excludedProductKeys?: string[];

  selectedCategories?: string[];

  excludedItems?: {
    products?: string[];
    categories?: string[];
  };
}


export type CustomerCouponPushAudience =
  | "all"
  | "new_users"
  | "inactive_30d"
  | "specific_outlet"
  | "segment";

export type CustomerCouponPushSegment =
  | "never_ordered"
  | "frequent"
  | "high_value";

export interface SendCustomerCouponPushInput {
  audience: CustomerCouponPushAudience;
  outletId?: string;
  segment?: CustomerCouponPushSegment;
}

export interface SendCustomerCouponPushResult {
  targeted: number;
  sent: number;
  failed: number;
  deactivated: number;
  audience: CustomerCouponPushAudience;
  segment?: CustomerCouponPushSegment;
}

export const getCustomerCoupons =
  async (): Promise<CustomerCoupon[]> => {
    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/customer-coupons`,
        {
          method: "GET",

          headers:
            getAdminSessionHeaders(),

          cache:
            "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch customer coupons"
    );

    if (
      !Array.isArray(
        result.data
      )
    ) {
      throw new Error(
        "Invalid customer coupons response"
      );
    }

    return result.data;
  };

export const createCustomerCoupon =
  async (
    data: CreateCustomerCouponInput
  ): Promise<CustomerCoupon> => {
    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/customer-coupons`,
        {
          method: "POST",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body:
            JSON.stringify(
              data
            ),

          cache:
            "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to create customer coupon"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid create customer coupon response"
      );
    }

    return result.data;
  };

export const updateCustomerCoupon =
  async (
    id: string,
    data:
      Partial<
        CreateCustomerCouponInput
      >
  ): Promise<CustomerCoupon> => {
    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/customer-coupons/${encodeURIComponent(
          id
        )}`,
        {
          method: "PATCH",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body:
            JSON.stringify(
              data
            ),

          cache:
            "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to update customer coupon"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid update customer coupon response"
      );
    }

    return result.data;
  };

export const toggleCustomerCoupon =
  async (
    id: string,
    active: boolean
  ): Promise<CustomerCoupon> => {
    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/customer-coupons/${encodeURIComponent(
          id
        )}/status`,
        {
          method: "PATCH",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body:
            JSON.stringify({
              active,
            }),

          cache:
            "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to update customer coupon status"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid customer coupon status response"
      );
    }

    return result.data;
  };

export const deleteCustomerCoupon =
  async (
    id: string
  ): Promise<void> => {
    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/customer-coupons/${encodeURIComponent(
          id
        )}`,
        {
          method: "DELETE",

          headers: {
            ...getAdminSessionHeaders(),
          },

          cache:
            "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to delete customer coupon"
    );
  };

export const sendCustomerCouponPush = async (
  id: string,
  data: SendCustomerCouponPushInput,
): Promise<SendCustomerCouponPushResult> => {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/customer-coupons/${encodeURIComponent(id)}/push`,
    {
      method: "POST",
      headers: {
        ...getAdminSessionHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
      cache: "no-store",
    },
  );

  const result = await parseJson(response);
  requireSuccess(result, "Failed to send customer coupon push");

  if (!result.data) {
    throw new Error("Invalid customer coupon push response");
  }

  return result.data as SendCustomerCouponPushResult;
};



// ============================================================
// LOYALTY CUSTOMERS
// ============================================================

export type LoyaltyCustomerSort =
  | "lowest_orders"
  | "highest_orders"
  | "most_frequent";

export interface LoyaltyCustomer {
  id: string;
  name: string;
  phone: string;
  totalOrders: number;
  lifetimeSpend: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  averageGapDays: number | null;
  ordersLast90Days: number;
}

export interface LoyaltyCustomersReport {
  generatedAt: string;
  outletId: string | null;
  sort: LoyaltyCustomerSort;
  dataScope: "qualifying_customer_app_orders_only";
  summary: {
    totalCustomers: number;
    totalOrders: number;
    lifetimeSpend: number;
  };
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
    hasPrevious: boolean;
    hasNext: boolean;
  };
  items: LoyaltyCustomer[];
}

export const getLoyaltyCustomers = async (input: {
  sort: LoyaltyCustomerSort;
  page: number;
  pageSize: number;
  outletId?: string | null;
}): Promise<LoyaltyCustomersReport> => {
  const query = buildQuery({
    sort: input.sort,
    page: input.page,
    pageSize: input.pageSize,
    outletId: input.outletId ?? undefined,
  });
  const response = await fetch(
    `${API_BASE_URL}/api/admin/business-insights/loyalty-customers${query}`,
    {
      method: "GET",
      headers: getAdminSessionHeaders(),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to fetch Loyalty Customers");
  if (!result.data?.pagination || !Array.isArray(result.data.items)) {
    throw new Error("Invalid Loyalty Customers response");
  }
  return result.data as LoyaltyCustomersReport;
};


// ============================================================
// SALES REPORT
// ============================================================

export type SalesPeriod =
  | "today"
  | "7days"
  | "30days"
  | "all";


export interface SalesReport {
  period: SalesPeriod;

  totalOrders: number;
  paidOrders: number;
  pendingPayments: number;
  cancelledOrders: number;

  revenue: number;
  averageOrderValue: number;
  discountGiven: number;

  dailySales: {
    date: string;
    sales: number;
  }[];
}


export const getSalesReport =
  async (
    period: SalesPeriod,
    outletId?: string
  ): Promise<SalesReport> => {

    const query =
      buildQuery({
        period,
        outletId,
      });

    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/sales${query}`,
        {
          method: "GET",

          headers:
            getAdminSessionHeaders(),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch sales report"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid sales report response"
      );
    }

    return result.data;
  };


// ============================================================
// ADMIN USER TYPES
// ============================================================

export type AdminRole =
  | "owner"
  | "manager";


export interface AdminUser {
  _id: string;

  name: string;
  email: string;

  role: AdminRole;

  outletId?:
    string | null;

  active: boolean;

  createdAt: string;
  updatedAt: string;
}


export interface CreateAdminUserInput {
  name: string;
  email: string;
  password: string;
  role: AdminRole;

  outletId?:
    string | null;
}


export interface UpdateAdminRoleInput {
  role: AdminRole;

  outletId?:
    string | null;
}


// ============================================================
// ADMIN USERS
// OWNER ONLY
// ============================================================

export const getAdminUsers =
  async (): Promise<
    AdminUser[]
  > => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/users`,
        {
          method: "GET",

          headers:
            getAdminSessionHeaders(),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch admin users"
    );

    if (
      !Array.isArray(
        result.data
      )
    ) {
      throw new Error(
        "Invalid admin users response"
      );
    }

    return result.data;
  };


export const createAdminUser =
  async (
    data: CreateAdminUserInput
  ): Promise<AdminUser> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/users`,
        {
          method: "POST",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify(
            data
          ),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to create admin user"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid create admin user response"
      );
    }

    return result.data;
  };


export const updateAdminStatus =
  async (
    id: string,
    active: boolean
  ): Promise<AdminUser> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/users/${encodeURIComponent(
          id
        )}/status`,
        {
          method: "PATCH",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            active,
          }),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to update admin status"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid admin status response"
      );
    }

    return result.data;
  };


export const updateAdminRole =
  async (
    id: string,
    data:
      | AdminRole
      | UpdateAdminRoleInput
  ): Promise<AdminUser> => {

    const payload:
      UpdateAdminRoleInput =
      typeof data ===
      "string"
        ? {
            role: data,
          }
        : data;

    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/users/${encodeURIComponent(
          id
        )}/role`,
        {
          method: "PATCH",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify(
            payload
          ),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to update admin role"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid admin role response"
      );
    }

    return result.data;
  };


// ============================================================
// AUDIT LOGS
// OWNER ONLY
// ============================================================

export interface AuditLog {
  _id: string;

  action: string;

  orderId?: string;
  paymentId?: string;
  deviceId?: string;

  metadata?: Record<
    string,
    unknown
  >;

  createdAt: string;
}


export interface GetAuditLogsParams {
  limit?: number;
  action?: string;
  orderId?: string;
}


export const getAuditLogs =
  async (
    params:
      GetAuditLogsParams = {}
  ): Promise<AuditLog[]> => {

    const query =
      buildQuery({
        limit:
          params.limit,
        action:
          params.action,
        orderId:
          params.orderId,
      });

    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/audit${query}`,
        {
          method: "GET",

          headers:
            getAdminSessionHeaders(),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch audit logs"
    );

    if (
      !Array.isArray(
        result.data
      )
    ) {
      throw new Error(
        "Invalid audit logs response"
      );
    }

    return result.data;
  };


// ============================================================
// COUNTER STAFF
// OWNER ONLY
// ============================================================

export interface CounterUser {
  id: string;
  userId: string;
  name: string;
  active: boolean;
  outletId?: string | null;
}


export const getCounterUsers =
  async (): Promise<
    CounterUser[]
  > => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/counters`,
        {
          method: "GET",

          headers:
            getAdminSessionHeaders(),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch counter users"
    );

    if (
      !Array.isArray(
        result.data
      )
    ) {
      throw new Error(
        "Invalid counter users response"
      );
    }

    return result.data;
  };


export const changeCounterPassword =
  async (
    id: string,
    newPassword: string
  ): Promise<CounterUser> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/counters/${encodeURIComponent(
          id
        )}/password`,
        {
          method: "PATCH",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            newPassword,
          }),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to change counter password"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid counter password response"
      );
    }

    return result.data;
  };


export const updateCounterStatus =
  async (
    id: string,
    active: boolean
  ): Promise<CounterUser> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/counters/${encodeURIComponent(
          id
        )}/status`,
        {
          method: "PATCH",

          headers: {
            ...getAdminSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            active,
          }),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to update counter status"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid counter status response"
      );
    }

    return result.data;
  };


export const logoutAllCounterSessions =
  async (
    id: string
  ): Promise<number> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/counters/${encodeURIComponent(
          id
        )}/logout-all`,
        {
          method: "POST",

          headers:
            getAdminSessionHeaders(),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to logout counter sessions"
    );

    return Number(
      result?.deletedCount ??
        0
    );
  };


// ============================================================
// PAYMENT TYPES
// ============================================================

export type PaymentMethod =
  | "upi"
  | "cash";


export type PaymentStatus =
  | "pending"
  | "paid"
  | "failed";


export interface Payment {
  _id: string;

  orderId: string;
  orderReference: string;

  outletId: string;

  amount: number;

  method:
    | "upi"
    | "cash";

  status: PaymentStatus;

  transactionId?: string;

  paidAt?: string;

  createdAt: string;
  updatedAt: string;
}


export interface CreatePaymentInput {
  orderId: string;

  method:
    | "upi"
    | "cash";
}


// ============================================================
// ADMIN PAYMENTS
//
// OWNER:
//   optional outletId
//
// MANAGER:
//   backend forces assigned outlet
// ============================================================

export const getAdminPayments =
  async (
    outletId?: string
  ): Promise<Payment[]> => {

    const query =
      buildQuery({
        outletId,
      });

    const response =
      await fetch(
        `${API_BASE_URL}/api/payments/admin${query}`,
        {
          method: "GET",

          headers:
            getAdminSessionHeaders(),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch payments"
    );

    if (
      !Array.isArray(
        result.data
      )
    ) {
      throw new Error(
        "Invalid payments response"
      );
    }

    return result.data;
  };


// ============================================================
// COUNTER PAYMENT
//
// These functions use the counter session header.
// ============================================================

const COUNTER_SESSION_STORAGE_KEY =
  "pwy_counter_session";


const getCounterSessionHeaders =
  (): Record<string, string> => {

    if (
      typeof window ===
      "undefined"
    ) {
      return {};
    }

    const sessionId =
      window.localStorage.getItem(
        COUNTER_SESSION_STORAGE_KEY
      ) ??
      window.sessionStorage.getItem(
        COUNTER_SESSION_STORAGE_KEY
      );

    if (!sessionId) {
      return {};
    }

    return {
      "X-Counter-Session":
        sessionId,
    };
  };


export interface PaymentWithQr {
  payment: Payment;

  qr?: {
    orderId: string;
    amount: number;
    upiId: string;
    upiUrl: string;
    qrDataUrl: string;
  } | null;
}


export const createPayment =
  async (
    data: CreatePaymentInput
  ): Promise<
    PaymentWithQr
  > => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/payments`,
        {
          method: "POST",

          headers: {
            ...getCounterSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify(
            data
          ),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to create payment"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid create payment response"
      );
    }

    return result.data;
  };


export const getPaymentByOrder =
  async (
    orderId: string
  ): Promise<
    PaymentWithQr
  > => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/payments/order/${encodeURIComponent(
          orderId
        )}`,
        {
          method: "GET",

          headers:
            getCounterSessionHeaders(),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch payment"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid payment response"
      );
    }

    return result.data;
  };


export const markPaymentAsPaid =
  async (
    paymentId: string,
    transactionId?: string
  ): Promise<Payment> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/payments/${encodeURIComponent(
          paymentId
        )}/paid`,
        {
          method: "PATCH",

          headers: {
            ...getCounterSessionHeaders(),
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            transactionId,
          }),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to mark payment as paid"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid paid payment response"
      );
    }

    return result.data;
  };


export const markPaymentAsFailed =
  async (
    paymentId: string
  ): Promise<Payment> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/payments/${encodeURIComponent(
          paymentId
        )}/failed`,
        {
          method: "PATCH",

          headers:
            getCounterSessionHeaders(),

          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to mark payment as failed"
    );

    if (
      !result.data
    ) {
      throw new Error(
        "Invalid failed payment response"
      );
    }

    return result.data;
  };


// ============================================================
// PUBLIC / CUSTOMER MENU
// ============================================================

export const getMenu =
  async (
    outletId: string
  ): Promise<MenuItem[]> => {

    const query =
      buildQuery({
        outletId,
      });

    const response =
      await fetch(
        `${API_BASE_URL}/api/menu${query}`,
        {
          method: "GET",
          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch menu"
    );

    if (
      !Array.isArray(
        result.data
      )
    ) {
      throw new Error(
        "Invalid menu response"
      );
    }

    return result.data;
  };


export const getMenuCategories = async (outletId: string): Promise<MenuCategory[]> => {
  const response = await fetch(
    `${API_BASE_URL}/api/menu/categories${buildQuery({ outletId })}`,
    { method: "GET", headers: getAdminSessionHeaders(), cache: "no-store" },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to fetch menu categories");
  if (!Array.isArray(result.data)) throw new Error("Invalid menu categories response");
  return result.data as MenuCategory[];
};

export const createMenuCategory = async (data: { outletId: string; name: string }): Promise<MenuCategory> => {
  const response = await fetch(`${API_BASE_URL}/api/menu/categories`, {
    method: "POST",
    headers: { ...getAdminSessionHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to create category");
  if (!result.data) throw new Error("Invalid category response");
  return result.data as MenuCategory;
};

export const toggleMenuVariant = async (
  id: string,
  variantName: string,
  active: boolean,
  outletId?: string,
): Promise<MenuItem> => {
  const response = await fetch(
    `${API_BASE_URL}/api/menu/${encodeURIComponent(id)}/variants/${encodeURIComponent(variantName)}/active`,
    {
      method: "PATCH",
      headers: { ...getAdminSessionHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ active, ...(outletId ? { outletId } : {}) }),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to update variant availability");
  if (!result.data) throw new Error("Invalid variant update response");
  return result.data as MenuItem;
};

export const toggleMenuAddOn = async (
  id: string,
  addOnName: string,
  active: boolean,
  outletId?: string,
): Promise<MenuItem> => {
  const response = await fetch(
    `${API_BASE_URL}/api/menu/${encodeURIComponent(id)}/addons/${encodeURIComponent(addOnName)}/active`,
    {
      method: "PATCH",
      headers: { ...getAdminSessionHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ active, ...(outletId ? { outletId } : {}) }),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to update add-on availability");
  if (!result.data) throw new Error("Invalid add-on update response");
  return result.data as MenuItem;
};

// ============================================================
// PUBLIC ADDONS
// ============================================================

export interface AddOn {
  _id: string;
  outletId?: string;

  name: string;

  prices: {
    regular?: number;
    medium?: number;
    big?: number;
  };

  active: boolean;

  createdAt: string;
  updatedAt: string;
}


export const getAddOns =
  async (
    outletId: string
  ): Promise<AddOn[]> => {

    const query =
      buildQuery({
        outletId,
      });

    const response =
      await fetch(
        `${API_BASE_URL}/api/addons${query}`,
        {
          method: "GET",
          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch add-ons"
    );

    if (
      !Array.isArray(
        result.data
      )
    ) {
      throw new Error(
        "Invalid add-ons response"
      );
    }

    return result.data;
  };


// ============================================================
// PUBLIC ACTIVE OFFERS
// ============================================================

export const getActiveOffers =
  async (
    outletId: string
  ): Promise<Offer[]> => {

    const query =
      buildQuery({
        outletId,
      });

    const response =
      await fetch(
        `${API_BASE_URL}/api/offers/active${query}`,
        {
          method: "GET",
          cache: "no-store",
        }
      );

    const result =
      await parseJson(
        response
      );

    requireSuccess(
      result,
      "Failed to fetch active offers"
    );

    if (
      !Array.isArray(
        result.data
      )
    ) {
      throw new Error(
        "Invalid active offers response"
      );
    }

    return result.data;
  };


// ============================================================
// FESTIVAL CAMPAIGNS
// OWNER ONLY
// ============================================================

export interface FestivalCampaign {
  id: string;
  name: string;
  enabled: boolean;
  assetBase: string;
  assetKey?: string;
  imageUrl?: string;
  title?: string;
  subtitle?: string;
  ctaText?: string;
  startsAt?: string;
  endsAt?: string;
  priority?: number;
  active?: boolean;
}

export interface FestivalCampaignInput {
  id: string;
  name: string;
  enabled: boolean;
  assetBase: string;
  assetKey?: string;
  imageUrl?: string;
  title?: string;
  subtitle?: string;
  ctaText?: string;
  startsAt?: string;
  endsAt?: string;
  priority?: number;
}

export const createFestivalBannerUpload = async (id: string, contentType: string) => {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/app-config/festivals/${encodeURIComponent(id)}/banner/presign`,
    {
      method: "POST",
      headers: { ...getAdminSessionHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ contentType }),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to create banner upload URL");
  return result.data as { assetKey: string; uploadUrl: string; publicUrl: string; contentType: string };
};

export const commitFestivalBannerUpload = async (id: string, assetKey: string): Promise<FestivalCampaign> => {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/app-config/festivals/${encodeURIComponent(id)}/banner/commit`,
    {
      method: "POST",
      headers: { ...getAdminSessionHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ assetKey }),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to save festival banner");
  return result.data as FestivalCampaign;
};

export const getFestivalCampaigns = async (): Promise<FestivalCampaign[]> => {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/app-config/festivals`,
    {
      method: "GET",
      headers: getAdminSessionHeaders(),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to fetch festival campaigns");
  if (!Array.isArray(result.data)) throw new Error("Invalid festival campaigns response");
  return result.data;
};

export const createFestivalCampaign = async (
  data: FestivalCampaignInput,
): Promise<FestivalCampaign> => {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/app-config/festivals`,
    {
      method: "POST",
      headers: { ...getAdminSessionHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(data),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to create festival campaign");
  return result.data as FestivalCampaign;
};

export const updateFestivalCampaign = async (
  id: string,
  data: Partial<FestivalCampaignInput>,
): Promise<FestivalCampaign> => {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/app-config/festivals/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { ...getAdminSessionHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(data),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to update festival campaign");
  return result.data as FestivalCampaign;
};

export const deleteFestivalCampaign = async (id: string): Promise<void> => {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/app-config/festivals/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers: getAdminSessionHeaders(),
      cache: "no-store",
    },
  );
  const result = await parseJson(response);
  requireSuccess(result, "Failed to delete festival campaign");
};

// ============================================================
// ADMIN LOGOUT
// ============================================================

export const logoutAdmin =
  (): void => {
    clearAdminSession();
  };
// ============================================================
// PHONE NUMBER OFFERS — INDEPENDENT AUTOMATIC PROMOTION MODULE
// ============================================================

export type PhoneNumberOfferScope = "specific_outlet" | "all_outlets";
export type PhoneNumberOfferCalculationMode = "direct" | "divisor";
export type PhoneNumberOfferAudience = "all" | "new_users" | "existing_customers" | "inactive_30d" | "segment";
export type PhoneNumberOfferSegment = "never_ordered" | "frequent" | "high_value";
export type PhoneNumberOfferFulfillment = "delivery" | "takeaway";
export type PhoneNumberOfferWeekday = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";

export interface PhoneNumberOffer {
  _id: string;
  name: string;
  description: string;
  active: boolean;
  scope: PhoneNumberOfferScope;
  outletId?: string | null;
  calculationMode: PhoneNumberOfferCalculationMode;
  divisor?: number | null;
  selectedProducts: string[];
  excludedProducts: string[];
  selectedProductKeys: string[];
  excludedProductKeys: string[];
  selectedCategories: string[];
  excludedCategories: string[];
  minEligibleOrderValue: number;
  maxEligibleOrderValue?: number | null;
  audience: PhoneNumberOfferAudience;
  audienceSegment?: PhoneNumberOfferSegment | null;
  totalUsageLimit?: number | null;
  usedCount: number;
  perCustomerLimit?: number | null;
  deviceRedemptionRestriction: boolean;
  weekdays: PhoneNumberOfferWeekday[];
  startDate: string;
  endDate: string;
  dailyStartTime: string;
  dailyEndTime: string;
  timezone: "Asia/Kolkata";
  fulfillmentTypes: PhoneNumberOfferFulfillment[];
  pushNotificationTitle: string;
  pushNotificationBody: string;
  redemptionCount?: number;
  customerUsageCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type CreatePhoneNumberOfferInput = Omit<PhoneNumberOffer,
  "_id" | "usedCount" | "redemptionCount" | "customerUsageCount" | "createdAt" | "updatedAt" | "timezone"
>;

export interface PhoneNumberOfferPushResult {
  targeted: number;
  sent: number;
  failed: number;
  deactivated: number;
  targetedCustomers: number;
}

export const getPhoneNumberOffers = async (): Promise<PhoneNumberOffer[]> => {
  const response = await fetch(`${API_BASE_URL}/api/admin/phone-number-offers`, {
    method: "GET", headers: getAdminSessionHeaders(), cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to fetch Phone Number Offers");
  return Array.isArray(result.data) ? result.data : [];
};

export const getPhoneNumberOffer = async (id: string): Promise<PhoneNumberOffer> => {
  const response = await fetch(`${API_BASE_URL}/api/admin/phone-number-offers/${encodeURIComponent(id)}`, {
    method: "GET", headers: getAdminSessionHeaders(), cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to fetch Phone Number Offer");
  return result.data as PhoneNumberOffer;
};

export const createPhoneNumberOffer = async (data: CreatePhoneNumberOfferInput): Promise<PhoneNumberOffer> => {
  const response = await fetch(`${API_BASE_URL}/api/admin/phone-number-offers`, {
    method: "POST",
    headers: { ...getAdminSessionHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(data), cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to create Phone Number Offer");
  return result.data as PhoneNumberOffer;
};

export const updatePhoneNumberOffer = async (id: string, data: CreatePhoneNumberOfferInput): Promise<PhoneNumberOffer> => {
  const response = await fetch(`${API_BASE_URL}/api/admin/phone-number-offers/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { ...getAdminSessionHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(data), cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to update Phone Number Offer");
  return result.data as PhoneNumberOffer;
};

export const togglePhoneNumberOffer = async (id: string, active: boolean): Promise<PhoneNumberOffer> => {
  const response = await fetch(`${API_BASE_URL}/api/admin/phone-number-offers/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    headers: { ...getAdminSessionHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ active }), cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to update Phone Number Offer status");
  return result.data as PhoneNumberOffer;
};

export const sendPhoneNumberOfferPush = async (id: string): Promise<PhoneNumberOfferPushResult> => {
  const response = await fetch(`${API_BASE_URL}/api/admin/phone-number-offers/${encodeURIComponent(id)}/push`, {
    method: "POST", headers: getAdminSessionHeaders(), cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, "Failed to send Phone Number Offer push");
  return result.data as PhoneNumberOfferPushResult;
};

// ============================================================
// GENERIC MANUAL PUSH + PERSISTENT DAILY PUSH SCHEDULES
// ============================================================

export type PushTargetScope = "specific_outlet" | "all_outlets";
export type PushAudienceType =
  | "all_outlet_customers"
  | "first_time_buyers"
  | "repeat_customers"
  | "frequent_customers"
  | "high_value_customers"
  | "recent_customers"
  | "lapsed_customers";

export interface PushAudienceConfig {
  type: PushAudienceType;
  days?: number;
  minimumSpend?: number;
}

export interface ManualPushInput {
  targetScope: PushTargetScope;
  outletId?: string | null;
  audience: PushAudienceConfig;
  title: string;
  message: string;
  imageAssetKey?: string | null;
  redirectUrl?: string | null;
}

export interface ManualPushPreview {
  eligibleCustomers: number;
  activeDevices: number;
  uniqueTokens: number;
  targetScope: PushTargetScope;
  outletIds: string[];
  audience: PushAudienceConfig;
}

export interface ManualPushResult {
  targeted: number;
  sent: number;
  failed: number;
  deactivated: number;
  uncertain: number;
  targetedCustomers: number;
  activeDevices: number;
  uniqueTokens: number;
  outletScope: PushTargetScope;
}

export interface PushBannerUploadUrl {
  assetKey: string;
  uploadUrl: string;
}

export interface PushDailySchedule {
  _id: string;
  name: string;
  targetScope: PushTargetScope;
  outletId: string | null;
  audience: PushAudienceConfig;
  sendTime: string;
  timezone: "Asia/Kolkata";
  nextRunAt: string;
  title: string;
  message: string;
  imageUrl: string | null;
  imageAssetKey: string | null;
  redirectUrl: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PushDailyScheduleInput {
  name: string;
  targetScope: PushTargetScope;
  outletId?: string | null;
  audience: PushAudienceConfig;
  sendTime: string;
  title: string;
  message: string;
  imageAssetKey?: string | null;
  redirectUrl?: string | null;
  enabled: boolean;
}

const manualPushUrl = (path: string) =>
  `${API_BASE_URL}/api/admin/send-push${path}`;

const manualPushJsonRequest = async <T>(
  path: string,
  method: string,
  data?: unknown,
  fallbackMessage = "Request failed",
): Promise<T> => {
  const response = await fetch(manualPushUrl(path), {
    method,
    headers: {
      ...getAdminSessionHeaders(),
      ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    cache: "no-store",
  });
  const result = await parseJson(response);
  requireSuccess(result, fallbackMessage);
  return result.data as T;
};

export const previewManualPush = (data: Omit<ManualPushInput, "title" | "message" | "imageAssetKey" | "redirectUrl">) =>
  manualPushJsonRequest<ManualPushPreview>("/preview", "POST", data, "Failed to preview audience");

export const sendManualPush = (data: ManualPushInput) =>
  manualPushJsonRequest<ManualPushResult>("/send", "POST", data, "Failed to send push notification");

export const createPushBannerUploadUrl = () =>
  manualPushJsonRequest<PushBannerUploadUrl>("/banner/upload-url", "POST", {}, "Failed to create banner upload URL");

export const confirmPushBannerUpload = (assetKey: string) =>
  manualPushJsonRequest<{ assetKey: string; imageUrl: string; contentType: string; size: number }>(
    "/banner/confirm",
    "POST",
    { assetKey },
    "Failed to verify uploaded banner",
  );

export const getPushDailySchedules = () =>
  manualPushJsonRequest<PushDailySchedule[]>("/schedules", "GET", undefined, "Failed to load daily push schedules");

export const createPushDailySchedule = (data: PushDailyScheduleInput) =>
  manualPushJsonRequest<PushDailySchedule>("/schedules", "POST", data, "Failed to create schedule");

export const updatePushDailySchedule = (id: string, data: PushDailyScheduleInput) =>
  manualPushJsonRequest<PushDailySchedule>(`/schedules/${encodeURIComponent(id)}`, "PUT", data, "Failed to update schedule");

export const setPushDailyScheduleEnabled = (id: string, enabled: boolean) =>
  manualPushJsonRequest<PushDailySchedule>(`/schedules/${encodeURIComponent(id)}/enabled`, "PATCH", { enabled }, "Failed to update schedule");

export const deletePushDailySchedule = async (id: string): Promise<void> => {
  await manualPushJsonRequest<unknown>(`/schedules/${encodeURIComponent(id)}`, "DELETE", undefined, "Failed to delete schedule");
};
