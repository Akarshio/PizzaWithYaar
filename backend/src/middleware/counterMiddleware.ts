import { Request, Response, NextFunction } from "express";

export const requireCounter = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const configuredKey = process.env.COUNTER_API_KEY;
  const receivedKey = req.header("x-counter-key");

  if (!configuredKey) {
    res.status(500).json({
      success: false,
      message: "Counter API key is not configured",
    });
    return;
  }

  if (!receivedKey || receivedKey !== configuredKey) {
    res.status(401).json({
      success: false,
      message: "Unauthorized counter device",
    });
    return;
  }

  next();
};