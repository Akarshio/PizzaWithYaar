import { Router } from 'express';
import { requireAdminAuth, requireAdminRole } from '../admin/adminAuth.middleware.js';
import { getServiceQualityReportController } from './serviceQuality.controller.js';

const router = Router();

router.get(
  '/service-quality',
  requireAdminAuth,
  requireAdminRole('owner', 'manager'),
  getServiceQualityReportController,
);

export default router;
