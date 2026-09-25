import type { Request, Response } from "express";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import { previewFeaturedCollectionCart } from "./collection-cart-preview.service.js";
import {
  commitCollectionImageUpload,
  createCollectionImageUpload,
  createFeaturedCollection,
  deleteFeaturedCollection,
  getFeaturedCollectionAdminList,
  getFeaturedCollectionDetail,
  getFeaturedCollectionMembership,
  getFeaturedCollectionsHome,
  getFeaturedCollectionSettings,
  updateFeaturedCollection,
  updateFeaturedCollectionSettings,
  previewFeaturedCollectionPromotion,
} from "./featured-collection.service.js";

const readOutletId = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export const getPublicFeaturedCollections = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const outletId = readOutletId(req.query.outletId);
    if (!outletId) {
      res.status(400).json({ success: false, message: "Outlet is required" });
      return;
    }
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    res.setHeader("Cache-Control", "no-store");
    res.json({
      success: true,
      data: await getFeaturedCollectionsHome(outletId, limit),
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to load Featured Collections",
    });
  }
};

export const getPublicFeaturedCollectionDetail = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const id = String(req.params.id ?? "").trim();
    const outletId = readOutletId(req.query.outletId);
    if (!id || !outletId) {
      res.status(400).json({ success: false, message: "Collection ID and outlet are required" });
      return;
    }

    res.setHeader("Cache-Control", "no-store");
    res.json({
      success: true,
      data: await getFeaturedCollectionDetail(id, outletId),
    });
  } catch (error) {
    res.status(404).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Featured Collection not found",
    });
  }
};

export const previewPublicFeaturedCollectionCart = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const outletId = readOutletId(req.body?.outletId);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!outletId) {
      res.status(400).json({ success: false, message: "Outlet is required" });
      return;
    }

    res.setHeader("Cache-Control", "no-store");
    res.json({
      success: true,
      data: await previewFeaturedCollectionCart({ outletId, items }),
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to calculate Featured Collection cart pricing",
    });
  }
};

export const getPublicFeaturedCollectionMembership = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const outletId = readOutletId(req.query.outletId);
    if (!outletId) {
      res.status(400).json({ success: false, message: "Outlet is required" });
      return;
    }

    res.setHeader("Cache-Control", "no-store");
    res.json({
      success: true,
      data: await getFeaturedCollectionMembership(outletId),
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to load collection membership",
    });
  }
};


export const previewAdminFeaturedCollectionPromotion = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const outletId = readOutletId(req.body?.outletId ?? req.admin?.outletId);
    if (!outletId) {
      res.status(400).json({ success: false, message: "Outlet is required" });
      return;
    }
    if (req.admin?.role === "manager" && outletId !== req.admin.outletId) {
      res.status(403).json({ success: false, message: "Manager cannot preview another outlet" });
      return;
    }

    const promotion = req.body?.promotion;
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!promotion || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ success: false, message: "Promotion and preview items are required" });
      return;
    }

    res.json({
      success: true,
      data: await previewFeaturedCollectionPromotion({ outletId, promotion, items }),
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to preview Featured Collection promotion",
    });
  }
};

export const getAdminFeaturedCollections = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const requestedOutletId = readOutletId(req.query.outletId);
    if (req.admin?.role === "manager") {
      if (!req.admin.outletId) {
        res.status(403).json({ success: false, message: "Manager is not assigned to an outlet" });
        return;
      }
      if (requestedOutletId && requestedOutletId !== req.admin.outletId) {
        res.status(403).json({ success: false, message: "Manager cannot access another outlet" });
        return;
      }
    }

    const outletId =
      req.admin?.role === "manager"
        ? req.admin.outletId ?? undefined
        : requestedOutletId || undefined;

    res.json({ success: true, data: await getFeaturedCollectionAdminList(outletId) });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to load Featured Collections",
    });
  }
};

export const createAdminFeaturedCollection = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const outletId = req.admin?.role === "manager" ? req.admin.outletId : req.body?.outletId;
    if (!outletId) {
      res.status(400).json({ success: false, message: "Outlet is required" });
      return;
    }

    const collection = await createFeaturedCollection({ ...req.body, outletId });
    res.status(201).json({ success: true, data: collection });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to create Featured Collection",
    });
  }
};

export const updateAdminFeaturedCollection = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = String(req.params.id ?? "").trim();
    const current = await getFeaturedCollectionAdminList(
      req.admin?.role === "manager" ? req.admin.outletId ?? undefined : undefined,
    );
    const found = current.find((item) => item.id === id);

    if (!found) {
      res.status(404).json({ success: false, message: "Featured Collection not found" });
      return;
    }

    if (req.admin?.role === "manager" && found.outletId !== req.admin.outletId) {
      res.status(403).json({ success: false, message: "Manager cannot modify another outlet" });
      return;
    }

    const collection = await updateFeaturedCollection(id, req.body ?? {});
    res.json({ success: true, data: collection });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to update Featured Collection",
    });
  }
};

export const deleteAdminFeaturedCollection = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = String(req.params.id ?? "").trim();
    await deleteFeaturedCollection(id);
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to delete Featured Collection",
    });
  }
};

export const createAdminCollectionImageUpload = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = String(req.params.id ?? "").trim();
    const contentType = String(req.body?.contentType ?? "").trim();
    if (!id || !contentType) {
      res.status(400).json({ success: false, message: "Collection ID and content type are required" });
      return;
    }

    const result = await createCollectionImageUpload(id, contentType);
    res.json({ success: true, data: result });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to create collection image upload",
    });
  }
};

export const commitAdminCollectionImageUpload = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = String(req.params.id ?? "").trim();
    const assetKey = String(req.body?.assetKey ?? "").trim();
    if (!id || !assetKey) {
      res.status(400).json({ success: false, message: "Collection ID and asset key are required" });
      return;
    }

    const collection = await commitCollectionImageUpload(id, assetKey);
    res.json({ success: true, data: collection });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to save collection image",
    });
  }
};

export const getAdminFeaturedCollectionSettings = async (
  _req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    res.json({ success: true, data: await getFeaturedCollectionSettings() });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to load collection settings",
    });
  }
};

export const updateAdminFeaturedCollectionSettings = async (
  _req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    res.json({ success: true, data: await updateFeaturedCollectionSettings(_req.body ?? {}) });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to update collection settings",
    });
  }
};
