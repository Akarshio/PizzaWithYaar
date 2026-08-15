import crypto from "crypto";

import {
  AdminSession,
} from "./adminSession.model.js";


// ============================================================
// SESSION DURATION
// ============================================================

const SESSION_DURATION =
  24 *
  60 *
  60 *
  1000;


// ============================================================
// CREATE ADMIN SESSION
// ============================================================

export const createAdminSession =
  async (
    adminId: string
  ) => {

    const sessionId =
      crypto
        .randomBytes(32)
        .toString("hex");


    const expiresAt =
      new Date(
        Date.now() +
        SESSION_DURATION
      );


    return await AdminSession.create({

      sessionId,

      adminId,

      expiresAt,

    });

  };


// ============================================================
// GET ADMIN SESSION
// ============================================================

export const getAdminSession =
  async (
    sessionId: string
  ) => {

    if (
      !sessionId ||
      !sessionId.trim()
    ) {

      return null;

    }


    return await AdminSession.findOne({

      sessionId:
        sessionId.trim(),

      expiresAt: {
        $gt: new Date(),
      },

    });

  };


// ============================================================
// DELETE ONE SESSION
// ============================================================

export const deleteAdminSession =
  async (
    sessionId: string
  ) => {

    if (
      !sessionId ||
      !sessionId.trim()
    ) {

      return null;

    }


    return await AdminSession.deleteOne({

      sessionId:
        sessionId.trim(),

    });

  };


// ============================================================
// DELETE ALL SESSIONS FOR ADMIN
//
// Used when:
// - Password changes
// - Admin is deactivated
// ============================================================

export const deleteAllAdminSessions =
  async (
    adminId: string
  ) => {

    return await AdminSession.deleteMany({

      adminId,

    });

  };


// ============================================================
// DELETE EXPIRED SESSIONS MANUALLY
//
// MongoDB TTL handles automatic deletion too.
// This function is useful for manual cleanup / maintenance.
// ============================================================

export const deleteExpiredAdminSessions =
  async () => {

    return await AdminSession.deleteMany({

      expiresAt: {
        $lte: new Date(),
      },

    });

  };