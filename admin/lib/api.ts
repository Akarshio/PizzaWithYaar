// ============================================================
// API BASE URL
// ============================================================

export const API_BASE_URL =
  "/api/backend";

// ============================================================
// TAB-BASED ADMIN SESSION
//
// Each browser tab has its own sessionStorage.
// This prevents Owner and Manager logins in different tabs
// from overwriting each other's session.
// ============================================================

const ADMIN_SESSION_STORAGE_KEY =
  "pwy_admin_session";


const getAdminSessionHeaders = (): Record<string, string> => {
  if (typeof window === "undefined") {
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
    "X-Admin-Session": sessionId,
  };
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
    | "completed"
    | "cancelled";

  createdAt: string;
  updatedAt: string;
}


export interface OrdersResponse {
  success: boolean;
  count: number;
  data: Order[];
}


// ============================================================
// ORDER STATUS
// ============================================================

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "completed"
  | "cancelled";


// ============================================================
// GET ALL ORDERS
// ============================================================

export const getOrders =
  async (): Promise<Order[]> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/orders`,
        {
          method: "GET",
          headers: getAdminSessionHeaders(),
          cache: "no-store",
        }
      );

    const result =
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to fetch orders"
      );
    }

    if (
      !result?.success ||
      !Array.isArray(
        result.data
      )
    ) {
      throw new Error(
        "Invalid orders response"
      );
    }

    return result.data;
  };


// ============================================================
// UPDATE ORDER STATUS
// ============================================================

export const updateOrderStatus =
  async (
    orderId: string,
    status: OrderStatus
  ): Promise<Order> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/orders/${encodeURIComponent(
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
          }),

          cache: "no-store",
        }
      );

    const result =
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to update order status"
      );
    }

    if (
      !result?.success ||
      !result?.data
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
}


export interface MenuAddOn {
  name: string;

  prices: {
    regular?: number;
    medium?: number;
    big?: number;
  };
}


export interface MenuItem {
  _id: string;

  name: string;

  category: string;

  description?: string;

  variants: MenuVariant[];

  addOns: MenuAddOn[];

  active: boolean;

  createdAt: string;

  updatedAt: string;
}


// ============================================================
// GET ADMIN MENU
// ============================================================

export const getAdminMenu =
  async (): Promise<MenuItem[]> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/menu/admin`,
        {
          method: "GET",
          headers: getAdminSessionHeaders(),
          cache: "no-store",
        }
      );

    const result =
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to fetch menu"
      );
    }

    if (
      !result?.success ||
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
// ============================================================

export interface CreateMenuItemInput {
  name: string;

  category: string;

  description?: string;

  variants: MenuVariant[];

  addOns: MenuAddOn[];

  active: boolean;
}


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
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to create menu item"
      );
    }

    if (
      !result?.success ||
      !result?.data
    ) {
      throw new Error(
        "Invalid create menu response"
      );
    }

    return result.data;
  };


// ============================================================
// UPDATE MENU ITEM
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
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to update menu item"
      );
    }

    if (
      !result?.success ||
      !result?.data
    ) {
      throw new Error(
        "Invalid update menu response"
      );
    }

    return result.data;
  };


// ============================================================
// TOGGLE MENU ITEM
// ============================================================

export const toggleMenuItem =
  async (
    id: string,
    active: boolean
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
          }),

          cache: "no-store",
        }
      );

    const result =
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to update menu status"
      );
    }

    if (
      !result?.success ||
      !result?.data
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

  createdAt: string;

  updatedAt: string;
}


export interface CreateOfferInput {
  name: string;

  discountType:
    | "flat"
    | "percentage";

  discountValue: number;

  minOrderValue: number;

  maxDiscount?: number;

  startAt: string;

  endAt: string;
}


// ============================================================
// GET ALL OFFERS
// ============================================================

export const getOffers =
  async (): Promise<Offer[]> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/offers`,
        {
          method: "GET",
          headers: getAdminSessionHeaders(),
          cache: "no-store",
        }
      );

    const result =
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to fetch offers"
      );
    }

    if (
      !result?.success ||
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
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to create offer"
      );
    }

    if (
      !result?.success ||
      !result?.data
    ) {
      throw new Error(
        "Invalid create offer response"
      );
    }

    return result.data;
  };


// ============================================================
// UPDATE OFFER
// ============================================================

export const updateOffer =
  async (
    id: string,
    data: Partial<CreateOfferInput>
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
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to update offer"
      );
    }

    if (
      !result?.success ||
      !result?.data
    ) {
      throw new Error(
        "Invalid update offer response"
      );
    }

    return result.data;
  };


// ============================================================
// TOGGLE OFFER STATUS
// ============================================================

export const toggleOffer =
  async (
    id: string,
    active: boolean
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
          }),

          cache: "no-store",
        }
      );

    const result =
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to update offer status"
      );
    }

    if (
      !result?.success ||
      !result?.data
    ) {
      throw new Error(
        "Invalid offer status response"
      );
    }

    return result.data;
  };


// ============================================================
// DELETE OFFER
// ============================================================

export const deleteOffer =
  async (
    id: string
  ): Promise<void> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/offers/${encodeURIComponent(
          id
        )}`,
        {
          method: "DELETE",
          headers: getAdminSessionHeaders(),
          cache: "no-store",
        }
      );

    const result =
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to delete offer"
      );
    }

    if (
      !result?.success
    ) {
      throw new Error(
        "Failed to delete offer"
      );
    }
  };


// ============================================================
// SALES REPORT
// OWNER ONLY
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
    period: SalesPeriod
  ): Promise<SalesReport> => {

    const response =
      await fetch(
        `/api/backend/api/admin/sales?period=${encodeURIComponent(
          period
        )}`,
        {
          method: "GET",
          headers: getAdminSessionHeaders(),
          cache: "no-store",
        }
      );

    const contentType =
      response.headers.get(
        "content-type"
      ) ?? "";

    if (
      !contentType.includes(
        "application/json"
      )
    ) {
      const text =
        await response.text();

      console.error(
        "Sales API returned non-JSON:",
        text.slice(0, 300)
      );

      throw new Error(
        `Sales API returned ${response.status} instead of JSON`
      );
    }

    const result =
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to fetch sales report"
      );
    }

    if (
      !result?.success ||
      !result?.data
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

  active: boolean;

  createdAt: string;

  updatedAt: string;
}


export interface CreateAdminUserInput {
  name: string;

  email: string;

  password: string;

  role: AdminRole;
}


// ============================================================
// GET ADMIN USERS
// Owner only
// ============================================================

export const getAdminUsers =
  async (): Promise<AdminUser[]> => {

    const response =
      await fetch(
        `${API_BASE_URL}/api/admin/users`,
        {
          method: "GET",

          headers: {
            ...getAdminSessionHeaders(),
          },

          cache: "no-store",
        }
      );

    const result =
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to fetch admin users"
      );
    }

    if (
      !result?.success ||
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

// ============================================================
// CREATE ADMIN USER
// Owner only
// ============================================================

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
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to create admin user"
      );
    }

    if (
      !result?.success ||
      !result?.data
    ) {
      throw new Error(
        "Invalid create admin user response"
      );
    }

    return result.data;
  };


// ============================================================
// UPDATE ADMIN STATUS
// Owner only
// ============================================================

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
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to update admin status"
      );
    }

    if (
      !result?.success ||
      !result?.data
    ) {
      throw new Error(
        "Invalid admin status response"
      );
    }

    return result.data;
  };


// ============================================================
// UPDATE ADMIN ROLE
// Owner only
// ============================================================

export const updateAdminRole =
  async (
    id: string,
    role: AdminRole
  ): Promise<AdminUser> => {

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

          body: JSON.stringify({
            role,
          }),

          cache: "no-store",
        }
      );

    const result =
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to update admin role"
      );
    }

    if (
      !result?.success ||
      !result?.data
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
    params: GetAuditLogsParams = {}
  ): Promise<AuditLog[]> => {

    const searchParams =
      new URLSearchParams();


    if (
      params.limit !== undefined
    ) {
      searchParams.set(
        "limit",
        String(
          params.limit
        )
      );
    }


    if (params.action) {
      searchParams.set(
        "action",
        params.action
      );
    }


    if (params.orderId) {
      searchParams.set(
        "orderId",
        params.orderId
      );
    }


    const query =
      searchParams.toString();


    const response =
      await fetch(
        `/api/backend/api/admin/audit${
          query
            ? `?${query}`
            : ""
        }`,
        {
          method: "GET",
          headers: getAdminSessionHeaders(),
          cache: "no-store",
        }
      );


    const result =
      await response.json();


    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to fetch audit logs"
      );
    }


    if (
      !result?.success ||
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
}

export const getCounterUsers =
  async (): Promise<CounterUser[]> => {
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
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to fetch counter users"
      );
    }

    if (
      !result?.success ||
      !Array.isArray(result.data)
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
        `${API_BASE_URL}/api/admin/counters/${encodeURIComponent(id)}/password`,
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
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to change counter password"
      );
    }

    if (
      !result?.success ||
      !result?.data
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
        `${API_BASE_URL}/api/admin/counters/${encodeURIComponent(id)}/status`,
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
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to update counter status"
      );
    }

    if (
      !result?.success ||
      !result?.data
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
        `${API_BASE_URL}/api/admin/counters/${encodeURIComponent(id)}/logout-all`,
        {
          method: "POST",
          headers:
            getAdminSessionHeaders(),
          cache: "no-store",
        }
      );

    const result =
      await response.json();

    if (!response.ok) {
      throw new Error(
        result?.message ??
          "Failed to logout counter sessions"
      );
    }

    return Number(
      result?.deletedCount ?? 0
    );
  };
