import {
  Router,
} from "express";

import {
  requireCustomerAuth,
} from "../customers/customerAuth.middleware.js";

import {
  createAddressController,
  deleteAddressController,
  getAddressController,
  getAddressesController,
  setDefaultAddressController,
  updateAddressController,
} from "./address.controller.js";

const router =
  Router();

router.use(
  requireCustomerAuth,
);

router.get(
  "/",
  getAddressesController,
);

router.get(
  "/:id",
  getAddressController,
);

router.post(
  "/",
  createAddressController,
);

router.patch(
  "/:id",
  updateAddressController,
);

router.patch(
  "/:id/default",
  setDefaultAddressController,
);

router.delete(
  "/:id",
  deleteAddressController,
);

export default router;