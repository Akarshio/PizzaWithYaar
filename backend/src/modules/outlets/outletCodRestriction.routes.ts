import { Router } from "express";
import {
  createOutletCodRestrictionController,
  deactivateOutletCodRestrictionController,
  listOutletCodRestrictionsController,
  updateOutletCodRestrictionController,
} from "./outletCodRestriction.controller.js";
import {
  requireAdminAuth,
  requireAdminRole,
} from "../admin/adminAuth.middleware.js";

const router = Router();

// Outlet-level COD control is owner-only; managers receive no new permissions.
router.use(requireAdminAuth);
router.use(requireAdminRole("owner"));

router.get("/", listOutletCodRestrictionsController);
router.post("/:outletId", createOutletCodRestrictionController);
router.patch("/:outletId/:restrictionId", updateOutletCodRestrictionController);
router.patch(
  "/:outletId/:restrictionId/deactivate",
  deactivateOutletCodRestrictionController,
);

export default router;
