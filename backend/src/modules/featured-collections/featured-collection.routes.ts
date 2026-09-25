import { Router } from "express";
import {
  commitAdminCollectionImageUpload,
  createAdminCollectionImageUpload,
  createAdminFeaturedCollection,
  deleteAdminFeaturedCollection,
  getAdminFeaturedCollectionSettings,
  getAdminFeaturedCollections,
  getPublicFeaturedCollectionDetail,
  getPublicFeaturedCollectionMembership,
  previewPublicFeaturedCollectionCart,
  previewAdminFeaturedCollectionPromotion,
  getPublicFeaturedCollections,
  updateAdminFeaturedCollection,
  updateAdminFeaturedCollectionSettings,
} from "./featured-collection.controller.js";
import { requireAdminAuth, requireAdminRole } from "../admin/adminAuth.middleware.js";
import { requireAdminPermission } from "../admin/admin.permissions.js";

export const featuredCollectionRoutes = Router();
featuredCollectionRoutes.get("/", getPublicFeaturedCollections);
featuredCollectionRoutes.post("/preview", previewPublicFeaturedCollectionCart);
featuredCollectionRoutes.get("/membership", getPublicFeaturedCollectionMembership);
featuredCollectionRoutes.get("/:id", getPublicFeaturedCollectionDetail);

export const featuredCollectionAdminRoutes = Router();
featuredCollectionAdminRoutes.use(requireAdminAuth);
featuredCollectionAdminRoutes.post(
  "/preview",
  requireAdminPermission("featured_collections.read"),
  previewAdminFeaturedCollectionPromotion,
);
featuredCollectionAdminRoutes.get(
  "/",
  requireAdminPermission("featured_collections.read"),
  getAdminFeaturedCollections,
);
featuredCollectionAdminRoutes.get(
  "/settings",
  requireAdminPermission("featured_collections.read"),
  getAdminFeaturedCollectionSettings,
);
featuredCollectionAdminRoutes.post(
  "/",
  requireAdminPermission("featured_collections.write"),
  requireAdminRole("owner"),
  createAdminFeaturedCollection,
);
featuredCollectionAdminRoutes.patch(
  "/settings",
  requireAdminPermission("featured_collections.write"),
  requireAdminRole("owner"),
  updateAdminFeaturedCollectionSettings,
);
featuredCollectionAdminRoutes.patch(
  "/:id",
  requireAdminPermission("featured_collections.write"),
  requireAdminRole("owner"),
  updateAdminFeaturedCollection,
);
featuredCollectionAdminRoutes.delete(
  "/:id",
  requireAdminPermission("featured_collections.delete"),
  requireAdminRole("owner"),
  deleteAdminFeaturedCollection,
);
featuredCollectionAdminRoutes.post(
  "/:id/image/presign",
  requireAdminPermission("featured_collections.write"),
  requireAdminRole("owner"),
  createAdminCollectionImageUpload,
);
featuredCollectionAdminRoutes.post(
  "/:id/image/commit",
  requireAdminPermission("featured_collections.write"),
  requireAdminRole("owner"),
  commitAdminCollectionImageUpload,
);
