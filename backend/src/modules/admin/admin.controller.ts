import {
  Request,
  Response,
} from "express";


import {
  createAdminUser,
  findAdminByEmail,
  getAllAdminUsers,
  setAdminUserStatus,
  updateAdminRole,
  verifyAdminPassword,
  getSalesReport,
  changeAdminPassword,
  type SalesPeriod,
} from "./admin.service.js";

import type {
  AuthenticatedAdminRequest,
} from "./adminAuth.middleware.js";


import type {
  AdminRole,
} from "./adminUser.model.js";


import {
  createAdminSession,
  deleteAdminSession,
} from "./adminSession.service.js";


// ============================================================
// ADMIN LOGIN
// ============================================================

export const adminLoginController =
async (
  req: Request,
  res: Response
): Promise<void> => {

  try {

    const {
      email,
      password,
    } = req.body;


    if (
      typeof email !== "string" ||
      typeof password !== "string"
    ) {

      res.status(400).json({
        success: false,
        message:
          "Email and password are required",
      });

      return;
    }


    const admin =
      await findAdminByEmail(
        email
      );


    if (!admin) {

      res.status(401).json({
        success: false,
        message:
          "Invalid email or password",
      });

      return;
    }


    if (!admin.active) {

      res.status(403).json({
        success: false,
        message:
          "Admin account is inactive",
      });

      return;
    }


    const passwordValid =
      await verifyAdminPassword(
        password,
        admin.passwordHash
      );


    if (!passwordValid) {

      res.status(401).json({
        success: false,
        message:
          "Invalid email or password",
      });

      return;
    }


    // ========================================================
    // CREATE DATABASE SESSION
    // ========================================================

    const session =
      await createAdminSession(
        admin._id.toString()
      );


    // ========================================================
    // RETURN SESSION ID
    //
    // DO NOT SET A SHARED COOKIE.
    //
    // The frontend stores this sessionId in sessionStorage,
    // which is tab-specific.
    // ========================================================

    res.status(200).json({

      success: true,

      data: {

        id:
          admin._id.toString(),

        name:
          admin.name,

        email:
          admin.email,

        role:
          admin.role,

        outletId:
          admin.outletId
            ? admin.outletId.toString()
            : null,

        active:
          admin.active,

        sessionId:
          session.sessionId,

      },

    });


  } catch (error) {

    console.error(
      "Admin login error:",
      error
    );


    res.status(500).json({

      success: false,

      message:
        "Internal server error",

    });

  }

};



// ============================================================
// ADMIN LOGOUT
// ============================================================

export const adminLogoutController =
async (
  req: Request,
  res: Response
): Promise<void> => {

  try {

    const sessionId =
      req.headers[
        "x-admin-session"
      ] as string | undefined;


    if (
      !sessionId ||
      !sessionId.trim()
    ) {

      res.status(200).json({
        success: true,
      });

      return;
    }


    await deleteAdminSession(
      sessionId.trim()
    );


    res.status(200).json({
      success: true,
    });


  } catch (error) {

    console.error(
      "Admin logout error:",
      error
    );


    res.status(500).json({
      success: false,
      message:
        "Logout failed",
    });

  }

};



// ============================================================
// CREATE ADMIN USER
// ============================================================

export const createAdminUserController =
async (
  req: Request,
  res: Response
): Promise<void> => {

  try {

    const {
      name,
      email,
      password,
      role,
      outletId,
    } = req.body;


    if (
      !name ||
      !email ||
      !password ||
      !role
    ) {

      res.status(400).json({
        success: false,
        message:
          "All fields are required",
      });

      return;
    }


    if (
      role !== "owner" &&
      role !== "manager"
    ) {

      res.status(400).json({
        success: false,
        message:
          "Invalid role",
      });

      return;
    }

    if (
      role === "manager" &&
      (
        typeof outletId !== "string" ||
        !outletId.trim()
      )
    ) {
      res.status(400).json({
        success: false,
        message:
          "outletId is required for manager",
      });

      return;
    }

    if (
      role === "owner" &&
      outletId
    ) {
      res.status(400).json({
        success: false,
        message:
          "outletId must not be provided for owner",
      });

      return;
    }


    const admin =
      await createAdminUser({

        name,
        email,
        password,

        role:
          role as AdminRole,

        outletId:
          typeof outletId === "string"
            ? outletId.trim()
            : null,

      });


    res.status(201).json({

      success: true,

      data: {

        id:
          admin._id.toString(),

        name:
          admin.name,

        email:
          admin.email,

        role:
          admin.role,

        active:
          admin.active,

      },

    });


  } catch (error) {

    res.status(400).json({

      success: false,

      message:
        error instanceof Error
          ? error.message
          : "Failed to create admin",

    });

  }

};



// ============================================================
// GET ADMIN USERS
// ============================================================

export const getAdminUsersController =
async (
  _req: Request,
  res: Response
): Promise<void> => {

  try {

    const admins =
      await getAllAdminUsers();


    res.status(200).json({

      success: true,

      count:
        admins.length,

      data:
        admins,

    });


  } catch (error) {

    res.status(500).json({

      success: false,

      message:
        "Failed to fetch admins",

    });

  }

};



// ============================================================
// UPDATE ADMIN STATUS
// ============================================================

export const updateAdminStatusController =
async (
  req: Request,
  res: Response
): Promise<void> => {

  try {

    const id =
      req.params.id as string;


    const {
      active,
    } = req.body;


    if (
      typeof active !== "boolean"
    ) {

      res.status(400).json({

        success: false,

        message:
          "active must be boolean",

      });

      return;

    }


    const admin =
      await setAdminUserStatus(
        id,
        active
      );


    res.status(200).json({

      success: true,

      data: {

        id:
          admin._id.toString(),

        name:
          admin.name,

        email:
          admin.email,

        role:
          admin.role,

        active:
          admin.active,

      },

    });


  } catch (error) {

    res.status(400).json({

      success: false,

      message:
        error instanceof Error
          ? error.message
          : "Failed to update status",

    });

  }

};



// ============================================================
// UPDATE ADMIN ROLE
// ============================================================

export const updateAdminRoleController =
async (
  req: Request<{
    id: string;
  }>,
  res: Response
): Promise<void> => {

  try {

    const id =
      req.params.id;


    const {
      role,
      outletId,
    } = req.body;


    if (
      role !== "owner" &&
      role !== "manager"
    ) {

      res.status(400).json({

        success: false,

        message:
          "Invalid role",

      });

      return;

    }

    if (
      role === "manager" &&
      (
        typeof outletId !== "string" ||
        !outletId.trim()
      )
    ) {
      res.status(400).json({
        success: false,
        message:
          "outletId is required for manager",
      });

      return;
    }

    if (
      role === "owner" &&
      outletId
    ) {
      res.status(400).json({
        success: false,
        message:
          "outletId must not be provided for owner",
      });

      return;
    }


    const admin =
      await updateAdminRole(
        id,
        role as AdminRole,
        typeof outletId === "string"
          ? outletId.trim()
          : null
      );


    res.status(200).json({

      success: true,

      data: {

        id:
          admin._id.toString(),

        name:
          admin.name,

        email:
          admin.email,

        role:
          admin.role,

        outletId:
          admin.outletId
            ? admin.outletId.toString()
            : null,

        active:
          admin.active,

      },

    });


  } catch (error) {

    console.error(
      "Update admin role error:",
      error
    );


    res.status(400).json({

      success: false,

      message:
        error instanceof Error
          ? error.message
          : "Failed to update role",

    });

  }

};



// ============================================================
// SALES REPORT
//
// OWNER:
//   no outletId -> all outlets
//   outletId -> selected outlet
//
// MANAGER:
//   assigned outlet only
// ============================================================

export const getSalesReportController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response
  ): Promise<void> => {

    try {

      const period =
        typeof req.query.period ===
        "string"
          ? req.query.period
          : "today";

      const allowed:
        SalesPeriod[] = [
          "today",
          "7days",
          "30days",
          "all",
        ];

      if (
        !allowed.includes(
          period as SalesPeriod
        )
      ) {
        res.status(400).json({
          success: false,
          message:
            "Invalid sales period",
        });

        return;
      }

      const requestedOutletId =
        typeof req.query.outletId ===
        "string"
          ? req.query.outletId.trim()
          : null;

      // --------------------------------------------------------
      // MANAGER
      // --------------------------------------------------------

      if (
        req.admin?.role ===
        "manager"
      ) {

        const managerOutletId =
          req.admin.outletId;

        if (!managerOutletId) {
          res.status(403).json({
            success: false,
            message:
              "Manager is not assigned to an outlet",
          });

          return;
        }

        if (
          requestedOutletId &&
          requestedOutletId !==
            managerOutletId
        ) {
          res.status(403).json({
            success: false,
            message:
              "Manager cannot access another outlet",
          });

          return;
        }

        const report =
          await getSalesReport(
            period as SalesPeriod,
            managerOutletId
          );

        res.status(200).json({
          success: true,
          data:
            report,
        });

        return;
      }

      // --------------------------------------------------------
      // OWNER
      // --------------------------------------------------------

      if (
        req.admin?.role ===
        "owner"
      ) {

        const report =
          await getSalesReport(
            period as SalesPeriod,
            requestedOutletId ??
              null
          );

        res.status(200).json({
          success: true,
          data:
            report,
        });

        return;
      }

      res.status(403).json({
        success: false,
        message:
          "Insufficient permissions",
      });

    } catch (error) {

      console.error(
        "Sales report error:",
        error
      );

      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to load sales report",
      });
    }
  };

// ============================================================
// CHANGE ADMIN PASSWORD
// ============================================================

export const changeAdminPasswordController =
async (
  req: AuthenticatedAdminRequest,
  res: Response
): Promise<void> => {

  try {

    if (!req.admin) {

      res.status(401).json({

        success: false,

        message:
          "Admin authentication required",

      });

      return;

    }


    const {
      currentPassword,
      newPassword,
    } = req.body;


    if (
      typeof currentPassword !==
      "string" ||
      typeof newPassword !==
      "string"
    ) {

      res.status(400).json({

        success: false,

        message:
          "Current password and new password are required",

      });

      return;

    }


    const admin =
      await changeAdminPassword(

        req.admin.id,

        currentPassword,

        newPassword

      );


    res.status(200).json({

      success: true,

      message:
        "Password changed successfully. Please login again.",

      data:
        admin,

    });

  } catch (error) {

    res.status(400).json({

      success: false,

      message:
        error instanceof Error
          ? error.message
          : "Failed to change password",

    });

  }

};