import {
  Router,
} from "express";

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


const router =
  Router();


// ============================================================
// ACTIVE OFFERS
//
// CUSTOMER / AGENT
// PUBLIC
// ============================================================

router.get(
  "/active",
  getActiveOffersController
);


// ============================================================
// ADMIN - GET ALL OFFERS
//
// OWNER + MANAGER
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
//
// OWNER + MANAGER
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
// ADMIN - CREATE
//
// OWNER ONLY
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
// ADMIN - UPDATE
//
// OWNER ONLY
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
// ADMIN - ACTIVE / INACTIVE
//
// OWNER ONLY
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
// ADMIN - DELETE
//
// OWNER ONLY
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