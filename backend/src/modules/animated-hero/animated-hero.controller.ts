import type { Request, Response } from "express";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import {
  commitAnimationUpload,
  createAnimatedHero,
  createAnimationUpload,
  deleteAnimatedHero,
  getActiveAnimatedHero,
  getAnimatedHeroAreaConfig,
  getAnimatedHeroes,
  updateAnimatedHeroAreaConfig,
  isAnimatedHeroMediaType,
  updateAnimatedHero,
  createAnimationAreaBackgroundUpload,
commitAnimationAreaBackgroundUpload
} from "./animated-hero.service.js";


export const getPublicAnimatedHeroAreaConfig = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json({success: true, data: await getAnimatedHeroAreaConfig()});
  } catch (error) {
    res.status(500).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : 'Failed to load animated hero area config',
    });
  }
};

export const getAdminAnimatedHeroAreaConfig = async (
  _req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    res.json({success: true, data: await getAnimatedHeroAreaConfig()});
  } catch (error) {
    res.status(500).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : 'Failed to load animated hero area config',
    });
  }
};

export const updateAdminAnimatedHeroAreaConfig = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const presentation = req.body?.presentation;
    if (presentation === undefined) {
      res.status(400).json({success: false, message: 'Animation area presentation is required'});
      return;
    }
    const config = await updateAnimatedHeroAreaConfig(presentation);
    res.json({success: true, data: config});
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : 'Failed to update animated hero area config',
    });
  }
};

export const createAdminAnimationAreaBackgroundUpload = async (
  _req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const contentType = String(_req.body?.contentType ?? '').trim().toLowerCase();
    const upload = await createAnimationAreaBackgroundUpload(contentType);
    res.json({success: true, data: upload});
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : 'Failed to create Animation Area background upload URL',
    });
  }
};

export const commitAdminAnimationAreaBackgroundUpload = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const assetKey = String(req.body?.assetKey ?? '').trim();
    if (!assetKey) {
      res.status(400).json({success: false, message: 'Animation Area background asset key is required'});
      return;
    }

    const config = await commitAnimationAreaBackgroundUpload(assetKey);
    res.json({success: true, data: config});
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : 'Failed to save Animation Area background asset',
    });
  }
};

export const getPublicAnimatedHero = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.json({ success: true, data: await getActiveAnimatedHero() });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to load animated hero",
    });
  }
};

export const getAdminAnimatedHeroes = async (
  _req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    res.json({ success: true, data: await getAnimatedHeroes() });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to load animated heroes",
    });
  }
};

export const createAdminAnimatedHero = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const hero = await createAnimatedHero(req.body ?? {});
    res.status(201).json({ success: true, data: hero });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to create animated hero",
    });
  }
};

export const updateAdminAnimatedHero = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = String(req.params.id ?? "").trim();
    if (!id) {
      res.status(400).json({ success: false, message: "Animated hero ID is required" });
      return;
    }

    const hero = await updateAnimatedHero(id, req.body ?? {});
    res.json({ success: true, data: hero });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to update animated hero",
    });
  }
};

export const deleteAdminAnimatedHero = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = String(req.params.id ?? "").trim();
    if (!id) {
      res.status(400).json({ success: false, message: "Animated hero ID is required" });
      return;
    }

    await deleteAnimatedHero(id);
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to delete animated hero",
    });
  }
};

export const createAdminAnimatedHeroUpload = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = String(req.params.id ?? "").trim();
    const mediaType = String(req.body?.mediaType ?? "").trim();
    const contentType = String(req.body?.contentType ?? "").trim().toLowerCase();

    if (!id || !isAnimatedHeroMediaType(mediaType)) {
      res.status(400).json({
        success: false,
        message: "A supported animated hero media type is required",
      });
      return;
    }

    const upload = await createAnimationUpload(id, mediaType, contentType);
    res.json({ success: true, data: upload });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to create animation upload URL",
    });
  }
};

export const commitAdminAnimatedHeroUpload = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = String(req.params.id ?? "").trim();
    const mediaType = String(req.body?.mediaType ?? "").trim();
    const assetKey = String(req.body?.assetKey ?? "").trim();

    if (!id || !assetKey || !isAnimatedHeroMediaType(mediaType)) {
      res.status(400).json({
        success: false,
        message: "Animated hero ID, media type and asset key are required",
      });
      return;
    }

    const hero = await commitAnimationUpload(id, mediaType, assetKey);
    res.json({ success: true, data: hero });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to save animated hero media",
    });
  }
};
