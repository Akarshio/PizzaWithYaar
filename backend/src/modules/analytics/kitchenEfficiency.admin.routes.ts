import {Router} from 'express';
import {requireAdminAuth, requireAdminRole} from '../admin/adminAuth.middleware.js';
import {getKitchenEfficiencyReportController} from './kitchenEfficiency.controller.js';

const router = Router();
router.get(
  '/kitchen-efficiency',
  requireAdminAuth,
  requireAdminRole('owner', 'manager'),
  getKitchenEfficiencyReportController,
);

export default router;
