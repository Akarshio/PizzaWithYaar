import {Router, type NextFunction, type Response} from 'express';
import jwt from 'jsonwebtoken';
import type {AuthenticatedCustomerRequest} from '../customers/customerAuth.middleware.js';
import {requireCustomerAuth} from '../customers/customerAuth.middleware.js';
import {
  associateCustomerAnalyticsSessionController,
  attributeCustomerAnalyticsOrderController,
  ingestCustomerAnalyticsEventsController,
} from './analytics.controller.js';

const router = Router();

/** Anonymous ingestion is supported; a valid Customer JWT is optional. */
const optionalCustomerAnalyticsAuth = (
  req: AuthenticatedCustomerRequest,
  _res: Response,
  next: NextFunction,
): void => {
  try {
    const authorization = req.headers.authorization;
    const secret = process.env.CUSTOMER_JWT_SECRET;
    if (authorization?.startsWith('Bearer ') && secret) {
      const token = authorization.slice(7).trim();
      const decoded = jwt.verify(token, secret) as jwt.JwtPayload;
      if (decoded.type === 'customer' && typeof decoded.sub === 'string') {
        req.customer = {id: decoded.sub};
      }
    }
  } catch {
    // Expired/missing JWTs fall back to anonymous-only event ingestion.
  }
  next();
};

router.post('/events', optionalCustomerAnalyticsAuth, ingestCustomerAnalyticsEventsController);
router.post('/session/associate', requireCustomerAuth, associateCustomerAnalyticsSessionController);
router.post('/orders/:orderId/attribution', requireCustomerAuth, attributeCustomerAnalyticsOrderController);

export default router;
