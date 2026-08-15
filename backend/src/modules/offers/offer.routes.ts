import { Router } from "express";

import {
  createOfferController,
  deleteOfferController,
  getActiveOffersController,
  getOfferController,
  getOffersController,
  toggleOfferController,
  updateOfferController,
} from "./offer.controller.js";

import {
  requireAdminAuth,
  requireAdminRole,
} from "../admin/adminAuth.middleware.js";

const router = Router();


// ============================================================
// ACTIVE OFFERS
// CUSTOMER / AGENT
// NO ADMIN AUTH
//
// IMPORTANT:
// Must stay BEFORE /:id
// ============================================================

router.get(
  "/active",
  getActiveOffersController
);


// ============================================================
// ADMIN - GET ALL OFFERS
// Owner + Manager
// ============================================================

router.get(
  "/",
  requireAdminAuth,
  requireAdminRole(
    "owner",
    "manager"
  ),
  getOffersController
);


// ============================================================
// ADMIN - GET OFFER BY ID
// Owner + Manager
// ============================================================

router.get(
  "/:id",
  requireAdminAuth,
  requireAdminRole(
    "owner",
    "manager"
  ),
  getOfferController
);


// ============================================================
// ADMIN - CREATE OFFER
// Owner only
// ============================================================

router.post(
  "/",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  createOfferController
);


// ============================================================
// ADMIN - UPDATE OFFER
// Owner only
// ============================================================

router.patch(
  "/:id",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  updateOfferController
);


// ============================================================
// ADMIN - ACTIVATE / DEACTIVATE
// Owner only
// ============================================================

router.patch(
  "/:id/status",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  toggleOfferController
);


// ============================================================
// ADMIN - DELETE OFFER
// Owner only
// ============================================================

router.delete(
  "/:id",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  deleteOfferController
);


export default router;