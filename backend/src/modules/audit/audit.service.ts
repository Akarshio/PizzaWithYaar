import mongoose from "mongoose";

import {
  AuditLog,
} from "./audit.model.js";


// ============================================================
// ADMIN ROLE
// ============================================================

export type AuditAdminRole =
  | "owner"
  | "manager";


// ============================================================
// CREATE AUDIT LOG INPUT
// ============================================================
//
// This remains backward compatible with the existing system.
//
// Existing call:
//
// createAuditLog({
//   action: "PAYMENT_CONFIRMED",
//   orderId: "...",
//   paymentId: ...,
//   deviceId: "COUNTER-01",
//   metadata: {...}
// });
//
// will continue working.
//
// New admin actions can additionally provide:
//
// adminId
// adminName
// adminEmail
// adminRole
// targetType
// targetId
// ============================================================

export interface CreateAuditLogInput {

  // ----------------------------------------------------------
  // REQUIRED ACTION
  // ----------------------------------------------------------

  action: string;


  // ----------------------------------------------------------
  // ADMIN ACTOR
  // ----------------------------------------------------------

  adminId?:
    string |
    mongoose.Types.ObjectId;

  adminName?: string;

  adminEmail?: string;

  adminRole?:
    AuditAdminRole;


  // ----------------------------------------------------------
  // TARGET
  // ----------------------------------------------------------

  targetType?: string;

  targetId?: string;


  // ----------------------------------------------------------
  // EXISTING ORDER
  // ----------------------------------------------------------

  orderId?: string;


  // ----------------------------------------------------------
  // EXISTING PAYMENT
  // ----------------------------------------------------------

  paymentId?:
    mongoose.Types.ObjectId;


  // ----------------------------------------------------------
  // DEVICE
  // ----------------------------------------------------------

  deviceId?: string;


  // ----------------------------------------------------------
  // DETAILS
  // ----------------------------------------------------------

  metadata?:
    Record<string, unknown>;

}


// ============================================================
// CREATE AUDIT LOG
// ============================================================

export const createAuditLog =
  async (
    data: CreateAuditLogInput
  ) => {

    // ========================================================
    // VALIDATE ACTION
    // ========================================================

    if (
      !data.action ||
      !data.action.trim()
    ) {

      throw new Error(
        "Audit action is required"
      );

    }


    // ========================================================
    // ADMIN ID NORMALIZATION
    // ========================================================

    let adminId:
      | mongoose.Types.ObjectId
      | undefined;


    if (
      data.adminId
    ) {

      if (
        data.adminId instanceof
        mongoose.Types.ObjectId
      ) {

        adminId =
          data.adminId;

      } else {

        if (
          !mongoose.Types.ObjectId.isValid(
            data.adminId
          )
        ) {

          throw new Error(
            "Invalid audit admin ID"
          );

        }


        adminId =
          new mongoose.Types.ObjectId(
            data.adminId
          );

      }

    }


    // ========================================================
    // CREATE DOCUMENT
    // ========================================================

    return await AuditLog.create({

      action:
        data.action.trim(),


      // ------------------------------------------------------
      // ADMIN
      // ------------------------------------------------------

      ...(adminId
        ? {
            adminId,
          }
        : {}),


      ...(data.adminName
        ? {
            adminName:
              data.adminName,
          }
        : {}),


      ...(data.adminEmail
        ? {
            adminEmail:
              data.adminEmail,
          }
        : {}),


      ...(data.adminRole
        ? {
            adminRole:
              data.adminRole,
          }
        : {}),


      // ------------------------------------------------------
      // TARGET
      // ------------------------------------------------------

      ...(data.targetType
        ? {
            targetType:
              data.targetType,
          }
        : {}),


      ...(data.targetId
        ? {
            targetId:
              data.targetId,
          }
        : {}),


      // ------------------------------------------------------
      // EXISTING FIELDS
      // ------------------------------------------------------

      ...(data.orderId
        ? {
            orderId:
              data.orderId,
          }
        : {}),


      ...(data.paymentId
        ? {
            paymentId:
              data.paymentId,
          }
        : {}),


      ...(data.deviceId
        ? {
            deviceId:
              data.deviceId,
          }
        : {}),


      // ------------------------------------------------------
      // METADATA
      // ------------------------------------------------------

      ...(data.metadata
        ? {
            metadata:
              data.metadata,
          }
        : {}),

    });

  };


// ============================================================
// CREATE ADMIN AUDIT LOG
// ============================================================
//
// Helper specifically for Admin actions.
//
// Controller/service can simply pass:
// req.admin
//
// This prevents every controller from manually constructing
// adminName/adminEmail/adminRole fields.
// ============================================================

export interface CreateAdminAuditLogInput {

  action: string;

  admin: {

    id: string;

    name: string;

    email: string;

    role:
      AuditAdminRole;

  };


  targetType?: string;

  targetId?: string;


  metadata?:
    Record<string, unknown>;

}


export const createAdminAuditLog =
  async (
    data: CreateAdminAuditLogInput
  ) => {

    return await createAuditLog({

      action:
        data.action,


      adminId:
        data.admin.id,


      adminName:
        data.admin.name,


      adminEmail:
        data.admin.email,


      adminRole:
        data.admin.role,


      targetType:
        data.targetType,


      targetId:
        data.targetId,


      metadata:
        data.metadata,

    });

  };


// ============================================================
// GET AUDIT LOGS
// ============================================================

export interface GetAuditLogsInput {

  limit?: number;

  action?: string;

  orderId?: string;

  adminId?: string;

  targetType?: string;

  targetId?: string;

}


// ============================================================
// GET AUDIT LOGS
// ============================================================

export const getAuditLogs =
  async (
    options:
      GetAuditLogsInput = {}
  ) => {

    const {

      limit = 100,

      action,

      orderId,

      adminId,

      targetType,

      targetId,

    } = options;


    // ========================================================
    // QUERY
    // ========================================================

    const query: {

      action?: string;

      orderId?: string;

      adminId?:
        mongoose.Types.ObjectId;

      targetType?: string;

      targetId?: string;

    } = {};


    // --------------------------------------------------------
    // ACTION
    // --------------------------------------------------------

    if (
      action &&
      action.trim()
    ) {

      query.action =
        action.trim();

    }


    // --------------------------------------------------------
    // ORDER
    // --------------------------------------------------------

    if (
      orderId &&
      orderId.trim()
    ) {

      query.orderId =
        orderId.trim();

    }


    // --------------------------------------------------------
    // ADMIN
    // --------------------------------------------------------

    if (
      adminId &&
      mongoose.Types.ObjectId.isValid(
        adminId
      )
    ) {

      query.adminId =
        new mongoose.Types.ObjectId(
          adminId
        );

    }


    // --------------------------------------------------------
    // TARGET TYPE
    // --------------------------------------------------------

    if (
      targetType &&
      targetType.trim()
    ) {

      query.targetType =
        targetType.trim();

    }


    // --------------------------------------------------------
    // TARGET ID
    // --------------------------------------------------------

    if (
      targetId &&
      targetId.trim()
    ) {

      query.targetId =
        targetId.trim();

    }


    // ========================================================
    // SAFE LIMIT
    // ========================================================

    const safeLimit =
      Math.min(

        Math.max(
          Number(limit) ||
            100,

          1
        ),

        500

      );


    // ========================================================
    // FETCH
    // ========================================================

    return await AuditLog.find(
      query
    )

      .sort({

        createdAt: -1,

      })

      .limit(

        safeLimit

      );

  };