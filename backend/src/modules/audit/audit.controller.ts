import {
  Request,
  Response,
} from "express";

import {
  getAuditLogs,
} from "./audit.service.js";


// ============================================================
// GET AUDIT LOGS
// OWNER ONLY
// ============================================================

export const getAuditLogsController =
  async (
    req: Request,
    res: Response
  ): Promise<void> => {

    try {

      const limit =
        typeof req.query.limit ===
        "string"
          ? Number(
              req.query.limit
            )
          : 100;


      const action =
        typeof req.query.action ===
        "string"
          ? req.query.action
          : undefined;


      const orderId =
        typeof req.query.orderId ===
        "string"
          ? req.query.orderId
          : undefined;


      const logs =
        await getAuditLogs({
          limit,
          action,
          orderId,
        });


      res.status(200).json({
        success: true,
        count: logs.length,
        data: logs,
      });

    } catch (error) {

      console.error(
        "Get audit logs error:",
        error
      );


      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch audit logs",
      });
    }
  };