import { Router } from "express";

import {
  adminLoginController,
  createAdminUserController,
  getAdminUsersController,
  updateAdminStatusController,
  updateAdminRoleController,
  getSalesReportController,
  adminLogoutController,
  changeAdminPasswordController,
} from "./admin.controller.js";

import {
  getAuditLogsController,
} from "../audit/audit.controller.js";

import {
  requireAdminAuth,
  requireAdminRole,
} from "./adminAuth.middleware.js";

import appConfigAdminRoutes from "./app-config.admin.routes.js";
import couponAdminRoutes from "../coupons/coupon.admin.routes.js";
import phoneNumberOfferAdminRoutes from "../phone-number-offers/phone-number-offer.admin.routes.js";
import myFeedRoutes from "../my-feed/myFeed.routes.js";
import analyticsAdminRoutes from "../analytics/analytics.admin.routes.js";
import kitchenEfficiencyAdminRoutes from "../analytics/kitchenEfficiency.admin.routes.js";
import serviceQualityAdminRoutes from "../analytics/serviceQuality.admin.routes.js";
import customersAnalyticsAdminRoutes from "../analytics/customersAnalytics.admin.routes.js";
import loyaltyCustomersAdminRoutes from "../analytics/loyaltyCustomers.admin.routes.js";
import offersAnalyticsAdminRoutes from "../analytics/offersAnalytics.admin.routes.js";

import {
  changeCounterPasswordController,
  getCounterUsersController,
  updateCounterStatusController,
  logoutAllCounterSessionsController,
} from "../counter/counterAuth.controller.js";

import {
  updateCustomerCodEligibility,
  updateCustomerCodEligibilityByPhone,
} from "../customers/customer.admin.controller.js";

const router =
  Router();

router.use(
  "/app-config",
  appConfigAdminRoutes,
);

router.use(
  "/customer-coupons",
  couponAdminRoutes,
);

router.use(
  "/phone-number-offers",
  phoneNumberOfferAdminRoutes,
);

// Additive, read-only Business Insights reporting. Existing /sales remains unchanged.
router.use(
  "/business-insights",
  myFeedRoutes,
);

// Dedicated Funnel reporting endpoint; Sales and My Feed APIs remain unchanged.
router.use(
  "/business-insights",
  analyticsAdminRoutes,
);

// Additive Kitchen Efficiency reporting; operational order and Sales APIs remain unchanged.
router.use(
  "/business-insights",
  kitchenEfficiencyAdminRoutes,
);

// Additive, read-only Service Quality reporting; unavailable rates are returned
// until immutable customer-communicated deadline history is available.
router.use(
  "/business-insights",
  serviceQualityAdminRoutes,
);

// Additive, read-only Customers Analytics reporting; operational customer/order APIs remain unchanged.
router.use(
  "/business-insights",
  customersAnalyticsAdminRoutes,
);

// Additive, read-only Loyalty Customers ranking with paginated full phone details.
router.use(
  "/business-insights",
  loyaltyCustomersAdminRoutes,
);

// Additive, read-only Offers Analytics; offer redemption and payment flows are untouched.
router.use(
  "/business-insights",
  offersAnalyticsAdminRoutes,
);


// ============================================================
// LOGIN
// PUBLIC
// ============================================================

router.post(
  "/login",
  adminLoginController,
);

router.post(
  "/logout",
  adminLogoutController,
);

router.patch(
  "/users/:id/password",
  requireAdminAuth,
  requireAdminRole(
    "owner",
  ),
  changeAdminPasswordController,
);


// ============================================================
// ADMIN USER MANAGEMENT
// OWNER ONLY
// ============================================================

router.get(
  "/users",
  requireAdminAuth,
  requireAdminRole(
    "owner",
  ),
  getAdminUsersController,
);

router.post(
  "/users",
  requireAdminAuth,
  requireAdminRole(
    "owner",
  ),
  createAdminUserController,
);

router.patch(
  "/users/:id/status",
  requireAdminAuth,
  requireAdminRole(
    "owner",
  ),
  updateAdminStatusController,
);

router.patch(
  "/users/:id/role",
  requireAdminAuth,
  requireAdminRole(
    "owner",
  ),
  updateAdminRoleController,
);


// ============================================================
// SALES
// OWNER + MANAGER
// ============================================================

router.get(
  "/sales",
  requireAdminAuth,
  requireAdminRole(
    "owner",
    "manager",
  ),
  getSalesReportController,
);


// ============================================================
// AUDIT LOGS
// OWNER ONLY
// ============================================================

router.get(
  "/audit",
  requireAdminAuth,
  requireAdminRole(
    "owner",
  ),
  getAuditLogsController,
);


// ============================================================
// CUSTOMER COD
// OWNER ONLY
//
// This changes only the customer's future COD eligibility.
// It does NOT mark an existing COD payment as paid.
// ============================================================

router.patch(
  "/customer/cod-status-by-phone",
  requireAdminAuth,
  requireAdminRole(
    "owner",
  ),
  updateCustomerCodEligibilityByPhone,
);

router.patch(
  "/customer/:customerId/cod-status",
  requireAdminAuth,
  requireAdminRole(
    "owner",
  ),
  updateCustomerCodEligibility,
);


// ============================================================
// COUNTER STAFF
// OWNER ONLY
// ============================================================

router.get(
  "/counters",
  requireAdminAuth,
  requireAdminRole("owner"),
  getCounterUsersController,
);

router.patch(
  "/counters/:id/password",
  requireAdminAuth,
  requireAdminRole("owner"),
  changeCounterPasswordController,
);

router.patch(
  "/counters/:id/status",
  requireAdminAuth,
  requireAdminRole("owner"),
  updateCounterStatusController,
);

router.post(
  "/counters/logout-all",
  requireAdminAuth,
  requireAdminRole("owner"),
  logoutAllCounterSessionsController,
);

export default router;