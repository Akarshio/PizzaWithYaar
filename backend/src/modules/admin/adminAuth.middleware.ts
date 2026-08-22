import {
  NextFunction,
  Request,
  Response,
} from "express";


import {
  getAdminById,
} from "./admin.service.js";


import {
  getAdminSession,
} from "./adminSession.service.js";


import type {
  AdminRole,
} from "./adminUser.model.js";



// ============================================================
// AUTH REQUEST
// ============================================================

export interface AuthenticatedAdminRequest
  extends Request {

  admin?: {

    id: string;

    role: AdminRole;

    name: string;

    email: string;

    outletId?: string | null;

  };

}



// ============================================================
// SESSION HEADER
// ============================================================
//
// Frontend sends:
//
// X-Admin-Session: <sessionId>
//
// Each browser tab stores its own sessionId in
// sessionStorage.
//
// ============================================================

const SESSION_HEADER =
  "x-admin-session";



// ============================================================
// REQUIRE ADMIN AUTH
// ============================================================

export const requireAdminAuth =
  async (
    req:
      AuthenticatedAdminRequest,

    res: Response,

    next: NextFunction

  ): Promise<void> => {

    try {

      // ======================================================
      // READ CURRENT TAB SESSION
      // ======================================================

      const sessionId =
        req.headers[
          SESSION_HEADER
        ] as string | undefined;



      // ======================================================
      // NO SESSION
      // ======================================================

      if (
        !sessionId ||
        !sessionId.trim()
      ) {

        res.status(401).json({

          success: false,

          message:
            "Admin authentication required",

        });

        return;

      }



      // ======================================================
      // FIND SESSION
      // ======================================================

      const session =
        await getAdminSession(
          sessionId.trim()
        );



      // ======================================================
      // INVALID / EXPIRED SESSION
      // ======================================================

      if (!session) {

        res.status(401).json({

          success: false,

          message:
            "Invalid or expired session",

        });

        return;

      }



      // ======================================================
      // FIND ADMIN FROM DATABASE
      // ======================================================

      const admin =
        await getAdminById(
          session.adminId.toString()
        );



      // ======================================================
      // ADMIN NOT FOUND
      // ======================================================

      if (!admin) {

        res.status(401).json({

          success: false,

          message:
            "Admin not found",

        });

        return;

      }



      // ======================================================
      // ADMIN INACTIVE
      // ======================================================

      if (!admin.active) {

        res.status(403).json({

          success: false,

          message:
            "Admin account inactive",

        });

        return;

      }



      // ======================================================
      // ATTACH LIVE ADMIN DATA
      //
      // IMPORTANT:
      //
      // role comes from MongoDB.
      // We do NOT trust the frontend/session for role.
      //
      // ======================================================

      req.admin = {

        id:
          admin._id.toString(),

        role:
          admin.role,

        name:
          admin.name,

        email:
          admin.email,

        outletId:
          admin.outletId
            ? admin.outletId.toString()
            : null,

      };



      // ======================================================
      // CONTINUE
      // ======================================================

      next();



    } catch (error) {

      console.error(
        "Admin authentication error:",
        error
      );


      res.status(500).json({

        success: false,

        message:
          "Authentication failed",

      });

    }

  };



// ============================================================
// ROLE CHECK
// ============================================================

export const requireAdminRole =
  (
    ...roles: AdminRole[]
  ) =>
  (
    req:
      AuthenticatedAdminRequest,

    res: Response,

    next: NextFunction

  ): void => {


    // ========================================================
    // AUTH CHECK
    // ========================================================

    if (!req.admin) {

      res.status(401).json({

        success: false,

        message:
          "Admin authentication required",

      });

      return;

    }



    // ========================================================
    // LIVE ROLE CHECK
    //
    // Role comes from MongoDB through req.admin.role.
    //
    // ========================================================

    if (
      !roles.includes(
        req.admin.role
      )
    ) {

      res.status(403).json({

        success: false,

        message:
          "Insufficient permissions",

      });

      return;

    }



    // ========================================================
    // AUTHORIZED
    // ========================================================

    next();

  };