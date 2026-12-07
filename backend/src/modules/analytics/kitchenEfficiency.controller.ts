import mongoose from 'mongoose';
import type {Response} from 'express';
import type {AuthenticatedAdminRequest} from '../admin/adminAuth.middleware.js';
import {buildMyFeedDatePeriods, MyFeedDateRangeError, type MyFeedPreset} from '../my-feed/myFeedDateRange.js';
import {getOrSetInsightsCache} from '../../lib/insightsCache.js';
import {getKitchenEfficiencyReport, KitchenEfficiencyDisabledError} from './kitchenEfficiency.service.js';

const ALLOWED_PRESETS: MyFeedPreset[] = [
  'today_so_far',
  'yesterday',
  'week_so_far',
  'last_week',
  'month_so_far',
  'last_month',
  'custom',
];

const queryString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.trim() : undefined;

export const getKitchenEfficiencyReportController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const presetValue = queryString(req.query.preset) ?? 'today_so_far';
    if (!ALLOWED_PRESETS.includes(presetValue as MyFeedPreset)) {
      res.status(400).json({success: false, message: 'Invalid Kitchen Efficiency date preset'});
      return;
    }

    const requestedOutletId = queryString(req.query.outletId) ?? null;
    let effectiveOutletId = requestedOutletId;

    if (req.admin?.role === 'manager') {
      const assignedOutletId = req.admin.outletId ?? null;
      if (!assignedOutletId) {
        res.status(403).json({success: false, message: 'Manager is not assigned to an outlet'});
        return;
      }
      if (requestedOutletId && requestedOutletId !== assignedOutletId) {
        res.status(403).json({success: false, message: 'Manager cannot access another outlet'});
        return;
      }
      effectiveOutletId = assignedOutletId;
    } else if (req.admin?.role !== 'owner') {
      res.status(403).json({success: false, message: 'Insufficient permissions'});
      return;
    }

    if (effectiveOutletId && !mongoose.isValidObjectId(effectiveOutletId)) {
      res.status(400).json({success: false, message: 'Invalid outletId'});
      return;
    }

    const now = new Date();
    const customStartDate = queryString(req.query.startDate);
    const customEndDate = queryString(req.query.endDate);
    const periods = buildMyFeedDatePeriods(
      presetValue as MyFeedPreset,
      now,
      customStartDate,
      customEndDate,
    );

    // Bound custom ranges before the aggregation reaches MongoDB.
    const rangeMs = periods.current.endAt.getTime() - periods.current.startAt.getTime();
    if (rangeMs > 366 * 24 * 60 * 60 * 1000) {
      throw new MyFeedDateRangeError('Custom date range cannot exceed 366 days');
    }

    const report = await getOrSetInsightsCache(
      'kitchen-efficiency',
      {
        preset: presetValue,
        outletId: effectiveOutletId,
        startDate: customStartDate,
        endDate: customEndDate,
      },
      () =>
        getKitchenEfficiencyReport({
          preset: presetValue as MyFeedPreset,
          outletId: effectiveOutletId,
          customStartDate,
          customEndDate,
          now,
        }),
    );

    res.status(200).json({success: true, data: report});
  } catch (error) {
    if (error instanceof KitchenEfficiencyDisabledError) {
      res.status(503).json({success: false, code: error.code, message: error.message});
      return;
    }
    if (error instanceof MyFeedDateRangeError) {
      res.status(error.statusCode).json({success: false, message: error.message});
      return;
    }
    console.error('[KITCHEN_EFFICIENCY] Report request failed', error);
    res.status(500).json({success: false, message: 'Unable to load Kitchen Efficiency reporting'});
  }
};
