import express from "express";
import cors from "cors";
import helmet from "helmet";

import menuRoutes from "./modules/menu/menu.routes.js";
import addonRoutes from "./modules/menu/addon.routes.js";
import orderRoutes from "./modules/orders/order.routes.js";
import offerRoutes from "./modules/offers/offer.routes.js";
import paymentRoutes from "./modules/payments/payment.routes.js";
import printRoutes from "./modules/printing/print.routes.js";
import agentRoutes from "./agent/agent.routes.js";
import adminRoutes from "./modules/admin/admin.routes.js";
import counterRoutes from "./modules/counter/counter.routes.js";
import cookieParser from "cookie-parser";
import { createRateLimiter } from "./middleware/rateLimit.middleware.js";
import outletRoutes from "./modules/outlets/outlet.routes.js";
import outletCodRestrictionRoutes from "./modules/outlets/outletCodRestriction.routes.js";
import auditRoutes from "./modules/audit/audit.routes.js";
import deviceRoutes from "./modules/devices/device.routes.js";
import customerRoutes from "./modules/customers/customer.routes.js";
import addressRoutes from "./modules/addresses/address.routes.js";
import serviceabilityRoutes from "./modules/serviceability/serviceability.routes.js";
import locationRoutes from "./modules/location/location.routes.js";
import appConfigRoutes from "./modules/app-config/app-config.routes.js";
import couponRoutes from "./modules/coupons/coupon.routes.js";
import phoneNumberOfferRoutes from "./modules/phone-number-offers/phone-number-offer.routes.js";
import customerHomeRoutes from "./modules/customerHome/customerHome.routes.js";
import customerAnalyticsRoutes from "./modules/analytics/analytics.routes.js";
import appConfigAdminRoutes from "./modules/admin/app-config.admin.routes.js";
import addonAdminRoutes from "./modules/addon/addon.admin.routes.js";
import menuCategoryRoutes from "./modules/menu/category.routes.js";
import {
  animatedHeroAdminRoutes,
  animatedHeroRoutes,
} from "./modules/animated-hero/animated-hero.routes.js";
import {
  featuredCollectionAdminRoutes,
  featuredCollectionRoutes,
} from "./modules/featured-collections/featured-collection.routes.js";
import manualPushRoutes from "./modules/manual-push/manualPush.routes.js";
import pushSchedulerRoutes from "./modules/manual-push/pushScheduler.routes.js";
import internalAlertRoutes from "./modules/order-alerts/internalAlert.routes.js";
import { compressResponses } from "./middleware/compressResponses.middleware.js";

const app = express();

app.use(
  "/api/app-config",
  appConfigRoutes
);

app.use(helmet());
app.use(cors());
app.use(compressResponses);
app.use(
  express.json({
    limit: "64kb",
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody =
        Buffer.from(buf);
    },
  }),
);
app.use(cookieParser());

// Cloud Tasks / Cloud Scheduler routes are protected by verified Google OIDC.
app.use("/internal/alerts", internalAlertRoutes);

// Dedicated customer analytics ingestion and order attribution.
// Mounted before the global /api throttle with its own higher limit so high-volume
// impression traffic never starves checkout, cart, or order APIs.
app.use(
  "/api/customer/analytics",
  createRateLimiter({
    windowMs: Number(process.env.ANALYTICS_RATE_WINDOW_MS ?? 60_000),
    max: Number(process.env.ANALYTICS_RATE_MAX ?? 1200),
    message: "Too many analytics requests. Please try again later.",
  }),
  customerAnalyticsRoutes,
);

// Global API throttle: protects all /api endpoints from accidental or abusive
// request floods. Route-specific limiters add tighter controls for OTP and
// external Google Maps proxy calls below.
app.use(
  "/api",
  createRateLimiter({
    windowMs: Number(
      process.env.GLOBAL_API_RATE_WINDOW_MS ??
        60_000,
    ),
    max: Number(
      process.env.GLOBAL_API_RATE_MAX ??
        240,
    ),
    message:
      "Too many API requests. Please try again later.",
  }),
);

app.use(
  "/api/animated-hero",
  animatedHeroRoutes,
);

app.use(
  "/api/featured-collections",
  featuredCollectionRoutes,
);

// ============================================================
// HEALTH
// ============================================================

app.get(
  "/api/health",
  (_req, res) => {
    res.status(200).json({
      success: true,
      message:
        "Pizza With Yaar backend is running",
    });
  }
);



// ============================================================
// CUSTOMER / COUNTER / AGENT
// ============================================================

app.use(
  "/api/menu",
  menuRoutes
);

app.use(
  "/api/addons",
  addonRoutes
);

app.use(
  "/api/orders",
  orderRoutes
);

app.use(
  "/api/offers",
  offerRoutes
);

app.use(
  "/api/payments",
  paymentRoutes
);

app.use(
  "/api/printing",
  printRoutes
);

app.use(
  "/api/counter",
  counterRoutes
);

app.use(
  "/api/agent",
  agentRoutes
);

// ============================================================
// ADMIN
// ============================================================

app.use(
  "/api/admin",
  adminRoutes
);

app.use(
  "/api/admin/send-push",
  manualPushRoutes,
);

app.use(
  "/api/internal/push-scheduler",
  pushSchedulerRoutes,
);

app.use(
  "/api/admin/app-config",
  appConfigAdminRoutes
);

app.use(
  "/api/admin/animated-hero",
  animatedHeroAdminRoutes,
);

app.use(
  "/api/admin/featured-collections",
  featuredCollectionAdminRoutes,
);

app.get(
  "/health",
  (_req, res) => {
    res.status(200).json({
      success: true,
      service:
        "pizza-with-yaar-backend",
      status: "healthy",
      timestamp:
        new Date().toISOString(),
    });
  }
);

app.get(
  "/ready",
  async (_req, res) => {
    try {
      const mongoose =
        await import("mongoose");

      if (
        mongoose.default.connection
          .readyState !== 1
      ) {
        res.status(503).json({
          success: false,
          status: "not_ready",
          database:
            "disconnected",
        });

        return;
      }

      res.status(200).json({
        success: true,
        status: "ready",
        database: "connected",
        timestamp:
          new Date().toISOString(),
      });
    } catch (error) {
      res.status(503).json({
        success: false,
        status: "not_ready",
      });
    }
  }
);

// ============================================================
// OUTLETS
// OWNER ONLY
// ============================================================

app.use(
  "/api/admin/outlets",
  outletRoutes
);
app.use(
  "/api/admin/outlets",
  outletRoutes
);

app.use(
  "/api/admin/outlet-cod-restrictions",
  outletCodRestrictionRoutes,
);

app.use(
  "/api/audit",
  auditRoutes
);

app.use(
  "/api/devices",
  deviceRoutes,
);

app.use(
  "/api/customer",
  customerRoutes,
);

app.use(
  "/api/customer/home",
  customerHomeRoutes,
);

app.use(
  "/api/customer/coupons",
  couponRoutes,
);

app.use(
  "/api/customer/phone-number-offers",
  phoneNumberOfferRoutes,
);

app.use(
  "/api/customer/addresses",
  addressRoutes,
);

app.use(
  "/api/customer/serviceability",
  serviceabilityRoutes,
);

app.use(
  "/api/customer/location",
  locationRoutes,
);


app.use(
  "/api/admin/addons",
  addonAdminRoutes,
);

app.use(
  "/api/menu/categories",
  menuCategoryRoutes,
);

export default app;


