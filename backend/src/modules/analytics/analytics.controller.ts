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
import {getOrSetInsightsCache} from '../../lib/insightsCache.js';

const ALLOWED_PRESETS: MyFeedPreset[] = [
  'today_so_far', 'yesterday', 'week_so_far', 'last_week', 'month_so_far', 'last_month', 'custom',
];

const queryString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.trim() : undefined;

const reportInputError = (res: Response, error: unknown, fallback: string): void => {
  if (error instanceof AnalyticsInputError || error instanceof MyFeedDateRangeError) {
    const code = error instanceof AnalyticsInputError ? error.code : 'ANALYTICS_DATE_RANGE_INVALID';
    res.status(error.statusCode).json({success: false, code, message: error.message});
    return;
  }
  console.error('[ANALYTICS] Request failed:', error);
  res.status(500).json({success: false, message: fallback});
};

export const ingestCustomerAnalyticsEventsController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  const body = req.body as {session?: IncomingAnalyticsSession; events?: IncomingAnalyticsEvent[]} | undefined;
  const safeEventNames = Array.isArray(body?.events)
    ? [...new Set(body.events.map((event) => String(event?.eventName ?? '')).filter((name) => /^[a-z_]{1,40}$/.test(name)))].slice(0, 12)
    : [];
  const safeIdSuffix = (value: unknown): string | null =>
    typeof value === 'string' && value.trim() ? value.trim().slice(-4) : null;
  const eventTimes = Array.isArray(body?.events)
    ? body.events.map((event) => new Date(String(event?.occurredAt ?? ''))).filter((date) => Number.isFinite(date.getTime()))
    : [];
  const diagnosticContext = {
    method: req.method,
    url: req.originalUrl.split('?')[0],
    eventCount: Array.isArray(body?.events) ? body.events.length : 0,
    eventNames: safeEventNames,
    analyticsEnabled: String(process.env.ANALYTICS_ENABLED ?? 'true').trim().toLowerCase() !== 'false',
    sessionOutletProvided: Boolean(body?.session?.outletId),
    sessionOutletSuffix: safeIdSuffix(body?.session?.outletId),
    eventOutletSuffixes: Array.isArray(body?.events)
      ? [...new Set(body.events.map((event) => safeIdSuffix(event?.outletId)).filter(Boolean))].slice(0, 8)
      : [],
    sessionStartedAt: typeof body?.session?.startedAt === 'string' ? body.session.startedAt : null,
    eventOccurredAtMin: eventTimes.length ? new Date(Math.min(...eventTimes.map((date) => date.getTime()))).toISOString() : null,
    eventOccurredAtMax: eventTimes.length ? new Date(Math.max(...eventTimes.map((date) => date.getTime()))).toISOString() : null,
  };

  try {
    if (!body?.session || !Array.isArray(body.events)) {
      console.warn('[ANALYTICS] ingestion_rejected', {
        ...diagnosticContext,
        statusCode: 400,
        reasonCode: 'ANALYTICS_INVALID_INPUT',
        reason: 'A session and events array are required',
      });
      res.status(400).json({success: false, code: 'ANALYTICS_INVALID_INPUT', message: 'A session and events array are required'});
      return;
    }
    const result = await ingestCustomerAnalyticsEvents(
      body.session,
      body.events,
      req.customer?.id ?? null,
    );
    console.info('[ANALYTICS] ingestion_accepted', {
      ...diagnosticContext,
      statusCode: 202,
      ...result,
      databaseName: mongoose.connection.name || 'unknown',
      sessionCollection: 'analyticssessions',
      eventCollection: 'analyticsevents',
    });
    res.status(202).json({success: true, data: result});
  } catch (error) {
    if (error instanceof AnalyticsInputError) {
      console.warn('[ANALYTICS] ingestion_rejected', {
        ...diagnosticContext,
        statusCode: error.statusCode,
        reasonCode: error.code,
        reason: error.message,
        databaseName: mongoose.connection.name || 'unknown',
      });
      res.status(error.statusCode).json({success: false, code: error.code, message: error.message});
      return;
    }
    console.error('[ANALYTICS] ingestion_persistence_failed', {
      ...diagnosticContext,
      statusCode: 500,
      reasonCode: 'ANALYTICS_PERSISTENCE_FAILED',
      errorName: error instanceof Error ? error.name : 'UnknownError',
      databaseName: mongoose.connection.name || 'unknown',
    });
    res.status(500).json({success: false, code: 'ANALYTICS_PERSISTENCE_FAILED', message: 'Unable to persist customer analytics events'});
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

    const customStartDate = queryString(req.query.startDate);
    const customEndDate = queryString(req.query.endDate);
    const report = await getOrSetInsightsCache(
      'funnel',
      {
        preset: presetValue,
        outletId: effectiveOutletId,
        startDate: customStartDate,
        endDate: customEndDate,
      },
      () =>
        getFunnelReport({
          preset: presetValue as MyFeedPreset,
          outletId: effectiveOutletId,
          customStartDate,
          customEndDate,
        }),
    );
    console.info('[ANALYTICS] funnel_report_generated', {
      url: req.originalUrl.split('?')[0],
      outletFiltered: Boolean(effectiveOutletId),
      periodStartAt: report.period.startAt,
      periodEndAt: report.period.endAt,
      sessionCollection: 'analyticssessions',
      eventCollection: 'analyticsevents',
      databaseName: mongoose.connection.name || 'unknown',
      funnelSessions: report.summary.funnelSessions,
      totalTrackedEvents: report.summary.totalTrackedEvents,
    });
    res.status(200).json({success: true, data: report});
  } catch (error) {
    reportInputError(res, error, 'Unable to load Funnel reporting');
  }
};
