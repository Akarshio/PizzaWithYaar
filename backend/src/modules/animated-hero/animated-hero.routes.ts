import { Router } from "express";
import {
  commitAdminAnimatedHeroUpload,
  createAdminAnimatedHero,
  createAdminAnimatedHeroUpload,
  deleteAdminAnimatedHero,
  getAdminAnimatedHeroes,
  getPublicAnimatedHero,
  getPublicAnimatedHeroAreaConfig,
  getAdminAnimatedHeroAreaConfig,
  updateAdminAnimatedHeroAreaConfig,
  createAdminAnimationAreaBackgroundUpload,
  commitAdminAnimationAreaBackgroundUpload,
  updateAdminAnimatedHero,
} from "./animated-hero.controller.js";
import { requireAdminAuth } from "../admin/adminAuth.middleware.js";
import { requireAdminPermission } from "../admin/admin.permissions.js";

export const animatedHeroRoutes = Router();
animatedHeroRoutes.get('/', getPublicAnimatedHero);
animatedHeroRoutes.get('/area-config', getPublicAnimatedHeroAreaConfig);

export const animatedHeroAdminRoutes = Router();
animatedHeroAdminRoutes.use(requireAdminAuth);

animatedHeroAdminRoutes.get(
  '/area-config',
  requireAdminPermission('animated_hero.read'),
  getAdminAnimatedHeroAreaConfig,
);
animatedHeroAdminRoutes.patch(
  '/area-config',
  requireAdminPermission('animated_hero.write'),
  updateAdminAnimatedHeroAreaConfig,
);

animatedHeroAdminRoutes.post(
  '/area-config/background/presign',
  requireAdminPermission('animated_hero.write'),
  createAdminAnimationAreaBackgroundUpload,
);
animatedHeroAdminRoutes.post(
  '/area-config/background/commit',
  requireAdminPermission('animated_hero.write'),
  commitAdminAnimationAreaBackgroundUpload,
);


animatedHeroAdminRoutes.get(
  "/",
  requireAdminPermission("animated_hero.read"),
  getAdminAnimatedHeroes,
);
animatedHeroAdminRoutes.post(
  "/",
  requireAdminPermission("animated_hero.write"),
  createAdminAnimatedHero,
);
animatedHeroAdminRoutes.patch(
  "/:id",
  requireAdminPermission("animated_hero.write"),
  updateAdminAnimatedHero,
);
animatedHeroAdminRoutes.delete(
  "/:id",
  requireAdminPermission("animated_hero.delete"),
  deleteAdminAnimatedHero,
);
animatedHeroAdminRoutes.post(
  "/:id/animation/presign",
  requireAdminPermission("animated_hero.write"),
  createAdminAnimatedHeroUpload,
);
animatedHeroAdminRoutes.post(
  "/:id/animation/commit",
  requireAdminPermission("animated_hero.write"),
  commitAdminAnimatedHeroUpload,
);
