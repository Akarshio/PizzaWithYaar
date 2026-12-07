import mongoose from 'mongoose';
import type {Response} from 'express';
import type {AuthenticatedAdminRequest} from '../admin/adminAuth.middleware.js';
import type {AuthenticatedCustomerRequest} from '../customers/customerAuth.middleware.js';
import {
  AnalyticsInputError,
  associateCurrentAnalyticsSession,
  getFunnelReport,
  ingestCustomerAnalyticsEvents,
  saveVerifiedCustomerOrderAttribution,
  type IncomingAnalyticsEvent,
  type IncomingAnalyticsSession,
} from './analytics.service.js';
import {MyFeedDateRangeError, type MyFeedPreset} from '../my-feed/myFeedDateRange.js';

const ALLOWED_PRESETS: MyFeedPreset[] = [
  'today_so_far', 'yesterday', 'week_so_far', 'last_week', 'month_so_far', 'last_month', 'custom',
];

const queryString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.trim() : undefined;

const reportInputError = (res: Response, error: unknown, fallback: string): void => {
  if (error instanceof AnalyticsInputError || error instanceof MyFeedDateRangeError) {
    res.status(error.statusCode).json({success: false, message: error.message});
    return;
  }
  console.error('[ANALYTICS] Request failed:', error);
  res.status(500).json({success: false, message: fallback});
};

export const ingestCustomerAnalyticsEventsController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const body = req.body as {session?: IncomingAnalyticsSession; events?: IncomingAnalyticsEvent[]} | undefined;
    if (!body?.session || !Array.isArray(body.events)) {
      res.status(400).json({success: false, message: 'A session and events array are required'});
      return;
    }
    const result = await ingestCustomerAnalyticsEvents(
      body.session,
      body.events,
      req.customer?.id ?? null,
    );
    res.status(202).json({success: true, data: result});
  } catch (error) {
    reportInputError(res, error, 'Unable to accept customer analytics events');
  }
};

export const associateCustomerAnalyticsSessionController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const {analyticsSessionId, anonymousId} = req.body ?? {};
    await associateCurrentAnalyticsSession(
      String(analyticsSessionId ?? ''),
      String(anonymousId ?? ''),
      req.customer!.id,
    );
    res.status(200).json({success: true});
  } catch (error) {
    reportInputError(res, error, 'Unable to associate customer analytics session');
  }
};

export const attributeCustomerAnalyticsOrderController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const body = req.body ?? {};
    const result = await saveVerifiedCustomerOrderAttribution({
      orderId: String(req.params.orderId ?? ''),
      analyticsSessionId: String(body.analyticsSessionId ?? ''),
      anonymousId: String(body.anonymousId ?? ''),
      sessionStartedAt: String(body.sessionStartedAt ?? ''),
      checkoutStartedAt: String(body.checkoutStartedAt ?? ''),
      checkoutAttemptId: String(body.checkoutAttemptId ?? ''),
      platform: body.platform,
      appVersion: String(body.appVersion ?? ''),
      customerId: req.customer!.id,
    });
    res.status(200).json({success: true, data: result});
  } catch (error) {
    reportInputError(res, error, 'Unable to attribute customer order analytics');
  }
};

export const getFunnelReportController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const presetValue = queryString(req.query.preset) ?? 'today_so_far';
    if (!ALLOWED_PRESETS.includes(presetValue as MyFeedPreset)) {
      res.status(400).json({success: false, message: 'Invalid Funnel date preset'});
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

    const report = await getFunnelReport({
      preset: presetValue as MyFeedPreset,
      outletId: effectiveOutletId,
      customStartDate: queryString(req.query.startDate),
      customEndDate: queryString(req.query.endDate),
    });
    res.status(200).json({success: true, data: report});
  } catch (error) {
    reportInputError(res, error, 'Unable to load Funnel reporting');
  }
};
