import {Router} from 'express';
import {requireAdminAuth, requireAdminRole} from '../admin/adminAuth.middleware.js';
import {getFunnelReportController} from './analytics.controller.js';

const router = Router();
router.get('/funnel', requireAdminAuth, requireAdminRole('owner', 'manager'), getFunnelReportController);
export default router;
