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
import outletRoutes from "./modules/outlets/outlet.routes.js";
import auditRoutes from "./modules/audit/audit.routes.js";
import deviceRoutes from "./modules/devices/device.routes.js";

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(cookieParser());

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
  "/api/audit",
  auditRoutes
);

app.use(
  "/api/devices",
  deviceRoutes,
);

export default app;
