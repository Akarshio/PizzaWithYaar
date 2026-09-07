import type {
  Response,
} from "express";

import type {
  AuthenticatedCustomerRequest,
} from "../customers/customerAuth.middleware.js";

import {
  createCustomerAddress,
  deleteCustomerAddress,
  getCustomerAddressById,
  getCustomerAddresses,
  setDefaultCustomerAddress,
  updateCustomerAddress,
  type CreateAddressInput,
  type UpdateAddressInput,
} from "./address.service.js";

export const getAddressesController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId =
        req.customer?.id;

      if (!customerId) {
        res.status(401).json({
          success: false,
          message:
            "Customer authentication required",
        });
        return;
      }

      const addresses =
        await getCustomerAddresses(
          customerId,
        );

      res.status(200).json({
        success: true,
        data: {
          addresses,
        },
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch addresses",
      });
    }
  };

export const getAddressController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId =
        req.customer?.id;

     const addressId =
  Array.isArray(req.params.id)
    ? req.params.id[0]
    : req.params.id;

      if (!customerId) {
        res.status(401).json({
          success: false,
          message:
            "Customer authentication required",
        });
        return;
      }

      if (!addressId) {
        res.status(400).json({
          success: false,
          message:
            "Address ID is required",
        });
        return;
      }

      const address =
        await getCustomerAddressById(
          customerId,
          addressId,
        );

      res.status(200).json({
        success: true,
        data: {
          address,
        },
      });
    } catch (error) {
      res.status(404).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Address not found",
      });
    }
  };

export const createAddressController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId =
        req.customer?.id;

      if (!customerId) {
        res.status(401).json({
          success: false,
          message:
            "Customer authentication required",
        });
        return;
      }

      const input =
        req.body as CreateAddressInput;

      const address =
        await createCustomerAddress(
          customerId,
          input,
        );

      res.status(201).json({
        success: true,
        data: {
          address,
        },
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to create address",
      });
    }
  };

export const updateAddressController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId =
        req.customer?.id;

      const addressId =
  Array.isArray(req.params.id)
    ? req.params.id[0]
    : req.params.id;

      if (!customerId) {
        res.status(401).json({
          success: false,
          message:
            "Customer authentication required",
        });
        return;
      }

      if (!addressId) {
        res.status(400).json({
          success: false,
          message:
            "Address ID is required",
        });
        return;
      }

      const input =
        req.body as UpdateAddressInput;

      const address =
        await updateCustomerAddress(
          customerId,
          addressId,
          input,
        );

      res.status(200).json({
        success: true,
        data: {
          address,
        },
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to update address",
      });
    }
  };

export const deleteAddressController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId =
        req.customer?.id;

      const addressId =
  Array.isArray(req.params.id)
    ? req.params.id[0]
    : req.params.id;

      if (!customerId) {
        res.status(401).json({
          success: false,
          message:
            "Customer authentication required",
        });
        return;
      }

      if (!addressId) {
        res.status(400).json({
          success: false,
          message:
            "Address ID is required",
        });
        return;
      }

      const result =
        await deleteCustomerAddress(
          customerId,
          addressId,
        );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to delete address",
      });
    }
  };

export const setDefaultAddressController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId =
        req.customer?.id;

      const addressId =
  Array.isArray(req.params.id)
    ? req.params.id[0]
    : req.params.id;

      if (!customerId) {
        res.status(401).json({
          success: false,
          message:
            "Customer authentication required",
        });
        return;
      }

      if (!addressId) {
        res.status(400).json({
          success: false,
          message:
            "Address ID is required",
        });
        return;
      }

      const address =
        await setDefaultCustomerAddress(
          customerId,
          addressId,
        );

      res.status(200).json({
        success: true,
        data: {
          address,
        },
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to set default address",
      });
    }
  };