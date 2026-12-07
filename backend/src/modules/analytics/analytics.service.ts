import {randomUUID} from 'node:crypto';
import mongoose, {type QueryFilter, type UpdateQuery} from 'mongoose';
import AnalyticsSession, {type IAnalyticsSession} from './analyticsSession.model.js';
import AnalyticsEvent, {type AnalyticsEventName, type IAnalyticsEvent} from './analyticsEvent.model.js';
import OrderAnalyticsAttribution from './orderAnalyticsAttribution.model.js';
import {Order} from '../orders/order.model.js';
import {Outlet} from '../outlets/outlet.model.js';
import {PaymentAttempt} from '../payments/payment-attempt.model.js';
import {CustomerCoupon} from '../coupons/customerCoupon.model.js';
import {couponAppliesToOutlet} from '../coupons/coupon.rules.js';
import {PhoneNumberOffer} from '../phone-number-offers/phone-number-offer.model.js';
import {buildMyFeedDatePeriods, type MyFeedPreset} from '../my-feed/myFeedDateRange.js';

const isAnalyticsEnabled = () => String(process.env.ANALYTICS_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
const isAnalyticsDiagnosticsEnabled = () => String(process.env.ANALYTICS_DIAGNOSTICS_ENABLED ?? '').trim().toLowerCase() === 'true';
const SESSION_INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STAGE_EVENTS: AnalyticsEventName[] = [
  'app_open', 'menu_opened', 'add_to_cart', 'checkout_started', 'order_placed', 'order_fulfilled',
];
const STAGE_LABELS = ['App Opens', 'Menu Opens', 'Add to Cart', 'Checkout Started', 'Orders Placed', 'Orders Fulfilled'];

export class AnalyticsInputError extends Error {
  statusCode: number;
  code: string;
  constructor(message: string, statusCode = 400, code = 'ANALYTICS_INVALID_INPUT') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const optionalObjectId = (value: unknown): mongoose.Types.ObjectId | null => {
  if (typeof value !== 'string' || !value.trim() || !mongoose.isValidObjectId(value)) return null;
  return new mongoose.Types.ObjectId(value);
};

const requiredString = (value: unknown, label: string, max = 180): string => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new AnalyticsInputError(`${label} is invalid`);
  }
  return value.trim();
};

const validIsoDate = (value: unknown, label: string): Date => {
  const date = typeof value === 'string' ? new Date(value) : new Date(Number.NaN);
  if (!Number.isFinite(date.getTime())) throw new AnalyticsInputError(`${label} is invalid`);
  const now = Date.now();
  if (date.getTime() > now + 5 * 60 * 1000) return new Date(now);
  return date;
};

const sanitizeProperties = (
  eventName: AnalyticsEventName,
  raw: Record<string, unknown>,
): Record<string, unknown> => {
  const text = (key: string, max = 180): string | undefined =>
    typeof raw[key] === 'string' ? String(raw[key]).trim().slice(0, max) : undefined;
  const result: Record<string, unknown> = {};
  const addText = (key: string, max?: number) => {
    const value = text(key, max);
    if (value) result[key] = value;
  };

  switch (eventName) {
    case 'banner_impression':
      addText('bannerId'); addText('placement'); addText('impressionId', 80);
      break;
    case 'item_impression':
      addText('productId'); addText('placement'); addText('impressionId', 80);
      break;
    case 'offer_impression': {
      const offerId = text('offerId', 64);
      const offerType = text('offerType', 40);
      if (offerId && mongoose.isValidObjectId(offerId)) result.offerId = offerId;
      if (offerType === 'customer_coupon' || offerType === 'phone_number_offer') result.offerType = offerType;
      addText('placement', 100);
      addText('impressionId', 80);
      addText('outletId', 64);
      break;
    }
    case 'menu_opened':
      addText('entryPoint', 80); addText('outletId', 180);
      break;
    case 'add_to_cart': {
      addText('productId'); addText('variantId', 120); addText('cartOrigin', 80);
      const quantity = Number(raw.quantityAdded);
      if (Number.isInteger(quantity) && quantity > 0 && quantity <= 100) result.quantityAdded = quantity;
      break;
    }
    case 'checkout_started': {
      addText('cartOrigin', 80);
      addText('checkoutAttemptId', 64);
      const mode = text('fulfilmentMode', 20);
      if (mode === 'delivery' || mode === 'takeaway') result.fulfilmentMode = mode;
      break;
    }
    default:
      break;
  }
  return result;
};

export interface IncomingAnalyticsEvent {
  schemaVersion: 1;
  eventId: string;
  eventName: AnalyticsEventName;
  occurredAt: string;
  analyticsSessionId: string;
  anonymousId: string;
  source: 'customer_app';
  platform: 'android' | 'ios';
  appVersion: string;
  outletId: string;
  properties?: Record<string, unknown>;
  dedupeKey?: string;
}

export interface IncomingAnalyticsSession {
  analyticsSessionId: string;
  anonymousId: string;
  startedAt: string;
  source: 'customer_app';
  platform: 'android' | 'ios';
  appVersion: string;
  outletId: string;
}

const assertUuid = (value: unknown, label: string): string => {
  const normalized = requiredString(value, label, 64);
  if (!UUID_PATTERN.test(normalized)) throw new AnalyticsInputError(`${label} must be a UUID`);
  return normalized;
};

const upsertSessionForActivity = async (
  sessionInput: IncomingAnalyticsSession,
  customerId: string | null,
  outletId: mongoose.Types.ObjectId,
): Promise<void> => {
  const analyticsSessionId = assertUuid(sessionInput.analyticsSessionId, 'analyticsSessionId');
  const anonymousId = assertUuid(sessionInput.anonymousId, 'anonymousId');
  const startedAt = validIsoDate(sessionInput.startedAt, 'startedAt');
  const platform = sessionInput.platform === 'ios' ? 'ios' : sessionInput.platform === 'android' ? 'android' : null;
  if (!platform) throw new AnalyticsInputError('platform is invalid');
  const appVersion = requiredString(sessionInput.appVersion, 'appVersion', 80);
  const now = new Date();
  const cutoff = new Date(now.getTime() - SESSION_INACTIVITY_TIMEOUT_MS);
  const verifiedCustomerId = customerId && mongoose.isValidObjectId(customerId)
    ? new mongoose.Types.ObjectId(customerId)
    : null;

  // One atomic conditional upsert prevents simultaneous app_open/home_impression
  // requests for a brand-new session from racing through findOne + create.
  // An expired or identity-mismatched record intentionally fails the filter;
  // the unique analyticsSessionId index then lets us return the right 409.
  const activeFilter = {
    analyticsSessionId,
    anonymousId,
    lastActivityAt: {$gt: cutoff},
  };
  const update: UpdateQuery<IAnalyticsSession> = {
    $set: {
      lastActivityAt: now,
      platform,
      appVersion,
      outletId,
      ...(verifiedCustomerId ? {customerId: verifiedCustomerId} : {}),
    },
    $setOnInsert: {
      analyticsSessionId,
      anonymousId,
      startedAt,
      source: 'customer_app' as const,
    },
  };
  const options = {upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true};

  try {
    const session = await AnalyticsSession.findOneAndUpdate(activeFilter, update, options);
    if (session) return;
    throw new AnalyticsInputError('Analytics session could not be created or updated', 409, 'ANALYTICS_SESSION_UPSERT_FAILED');
  } catch (error: any) {
    if (error?.code !== 11000) throw error;

    // A concurrent first request may have inserted the unique session after
    // this request evaluated the upsert filter. Re-read only to distinguish
    // that legitimate race from an expired or mismatched session.
    const existing = await AnalyticsSession.findOne({analyticsSessionId}).lean();
    if (!existing) throw error;
    if (existing.anonymousId !== anonymousId) {
      throw new AnalyticsInputError('Analytics session identity mismatch', 409, 'ANALYTICS_SESSION_IDENTITY_MISMATCH');
    }
    if (now.getTime() - new Date(existing.lastActivityAt).getTime() >= SESSION_INACTIVITY_TIMEOUT_MS) {
      throw new AnalyticsInputError('Analytics session expired; create a new analytics session', 409, 'ANALYTICS_SESSION_EXPIRED');
    }

    const racedUpdate = await AnalyticsSession.findOneAndUpdate(activeFilter, update, {
      ...options,
      upsert: false,
    });
    if (!racedUpdate) {
      const latest = await AnalyticsSession.findOne({analyticsSessionId}).select({lastActivityAt: 1, anonymousId: 1}).lean();
      if (latest?.anonymousId !== anonymousId) {
        throw new AnalyticsInputError('Analytics session identity mismatch', 409, 'ANALYTICS_SESSION_IDENTITY_MISMATCH');
      }
      throw new AnalyticsInputError('Analytics session expired; create a new analytics session', 409, 'ANALYTICS_SESSION_EXPIRED');
    }
  }
};

export const ingestCustomerAnalyticsEvents = async (
  sessionInput: IncomingAnalyticsSession,
  incomingEvents: IncomingAnalyticsEvent[],
  authenticatedCustomerId: string | null,
): Promise<{accepted: number; duplicates: number}> => {
  if (!isAnalyticsEnabled()) {
    throw new AnalyticsInputError(
      'Customer analytics ingestion is disabled by ANALYTICS_ENABLED=false',
      503,
      'ANALYTICS_DISABLED',
    );
  }
  if (!Array.isArray(incomingEvents) || incomingEvents.length < 1 || incomingEvents.length > 50) {
    throw new AnalyticsInputError('Submit between 1 and 50 analytics events');
  }

  const sessionId = assertUuid(sessionInput.analyticsSessionId, 'session.analyticsSessionId');
  const sessionAnonId = assertUuid(sessionInput.anonymousId, 'session.anonymousId');
  const sessionOutletId = optionalObjectId(sessionInput.outletId);
  if (!sessionOutletId) throw new AnalyticsInputError('session.outletId is required and must be a valid outlet id');

  const eventOutletIds = incomingEvents.map((incoming, index) => {
    const eventOutletId = optionalObjectId(incoming.outletId);
    if (!eventOutletId) throw new AnalyticsInputError(`events[${index}].outletId is required and must be a valid outlet id`);
    return eventOutletId;
  });
  const outletIdsToVerify = [...new Map(
    [sessionOutletId, ...eventOutletIds].map(id => [String(id), id]),
  ).values()];
  const existingOutlets = await Outlet.find({_id: {$in: outletIdsToVerify}}).select({_id: 1}).lean();
  const existingOutletIds = new Set(existingOutlets.map(outlet => String(outlet._id)));
  const missingOutletId = outletIdsToVerify.find(id => !existingOutletIds.has(String(id)));
  if (missingOutletId) throw new AnalyticsInputError('An analytics event references an outlet that does not exist', 404);

  await upsertSessionForActivity(sessionInput, authenticatedCustomerId, sessionOutletId);
  const session = await AnalyticsSession.findOne({analyticsSessionId: sessionId}).lean();
  if (!session || session.anonymousId !== sessionAnonId) {
    throw new AnalyticsInputError('Analytics session could not be verified', 409);
  }
  const trustedCustomerId = authenticatedCustomerId && mongoose.isValidObjectId(authenticatedCustomerId)
    ? new mongoose.Types.ObjectId(authenticatedCustomerId)
    : session.customerId ?? null;

  let accepted = 0;
  let duplicates = 0;
  for (const [incomingIndex, incoming] of incomingEvents.entries()) {
    const eventId = assertUuid(incoming.eventId, 'eventId');
    if (incoming.schemaVersion !== 1) throw new AnalyticsInputError('Unsupported analytics schemaVersion');
    if (incoming.source !== 'customer_app') throw new AnalyticsInputError('Unsupported analytics source');
    if (incoming.analyticsSessionId !== sessionId || incoming.anonymousId !== sessionAnonId) {
      throw new AnalyticsInputError('Analytics event session identity mismatch');
    }
    if (incoming.platform !== 'android' && incoming.platform !== 'ios') {
      throw new AnalyticsInputError('Analytics event platform is invalid');
    }
    const eventName = incoming.eventName;
    if (!['app_open', 'home_impression', 'banner_impression', 'item_impression', 'offer_impression', 'menu_opened', 'add_to_cart', 'checkout_started'].includes(eventName)) {
      // Order events are issued only from backend-verified order records.
      throw new AnalyticsInputError('This analytics event must be generated by the backend');
    }
    const occurredAt = validIsoDate(incoming.occurredAt, 'occurredAt');
    const properties = sanitizeProperties(eventName, incoming.properties ?? {});
    const outletId = eventOutletIds[incomingIndex];
    if (eventName === 'offer_impression') {
      const offerId = properties.offerId as string | undefined;
      const offerType = properties.offerType as string | undefined;
      const impressionId = properties.impressionId as string | undefined;
      if (!offerId || !offerType || !impressionId) {
        throw new AnalyticsInputError('Offer impressions require offerId, offerType and impressionId');
      }
      if (properties.outletId && String(properties.outletId) !== String(outletId)) {
        throw new AnalyticsInputError('Offer impression outlet does not match its event outlet');
      }
      const offerObjectId = new mongoose.Types.ObjectId(offerId);
      let offerIsAvailableForOutlet = false;
      if (offerType === 'customer_coupon') {
        // Keep the selected document hydrated so Mongoose retains the model's
        // declared scope/outletId fields for the shared coupon rule helper.
        const configuredCoupon = await CustomerCoupon.findById(offerObjectId)
          .select({ scope: 1, outletId: 1 });
        offerIsAvailableForOutlet = Boolean(
          configuredCoupon && couponAppliesToOutlet(configuredCoupon, outletId),
        );
      } else {
        const configuredPhoneOffer = await PhoneNumberOffer.exists({
          _id: offerObjectId,
          active: true,
          $or: [
            { scope: 'all_outlets', outletId: null },
            { scope: 'specific_outlet', outletId },
          ],
        });
        offerIsAvailableForOutlet = Boolean(configuredPhoneOffer);
      }
      if (!offerIsAvailableForOutlet) {
        throw new AnalyticsInputError('Offer impression does not reference an offer available to this outlet', 404);
      }
    }
    // Session-only events are deduplicated with server-derived keys. Offer
    // exposure is separately deduplicated by its unique visible-exposure ID.
    const dedupeKey = eventName === 'app_open' || eventName === 'home_impression'
      ? `${eventName}:${sessionId}`
      : eventName === 'offer_impression'
        ? `offer_impression:${sessionId}:${String(properties.offerType)}:${String(properties.offerId)}:${String(properties.impressionId)}`
        : undefined;

    try {
      await AnalyticsEvent.create({
        schemaVersion: 1,
        eventId,
        ...(dedupeKey ? {dedupeKey} : {}),
        eventName,
        occurredAt,
        receivedAt: new Date(),
        analyticsSessionId: sessionId,
        anonymousId: sessionAnonId,
        customerId: trustedCustomerId,
        source: 'customer_app',
        platform: incoming.platform,
        appVersion: requiredString(incoming.appVersion, 'event.appVersion', 80),
        outletId,
        properties,
      });
      accepted += 1;
    } catch (error: any) {
      if (error?.code === 11000) {
        duplicates += 1;
        continue;
      }
      throw error;
    }
  }

  if (trustedCustomerId) {
    await AnalyticsSession.updateOne(
      {analyticsSessionId: sessionId},
      {$set: {customerId: trustedCustomerId}},
    );
  }
  return {accepted, duplicates};
};

export const associateCurrentAnalyticsSession = async (
  analyticsSessionId: string,
  anonymousId: string,
  customerId: string,
): Promise<void> => {
  if (!isAnalyticsEnabled()) return;
  const cleanSessionId = assertUuid(analyticsSessionId, 'analyticsSessionId');
  const cleanAnonymousId = assertUuid(anonymousId, 'anonymousId');
  if (!mongoose.isValidObjectId(customerId)) throw new AnalyticsInputError('Customer identity is invalid', 401);
  const session = await AnalyticsSession.findOne({analyticsSessionId: cleanSessionId});
  if (!session || session.anonymousId !== cleanAnonymousId) {
    throw new AnalyticsInputError('Analytics session was not found', 404);
  }
  if (Date.now() - new Date(session.lastActivityAt).getTime() >= SESSION_INACTIVITY_TIMEOUT_MS) {
    throw new AnalyticsInputError('Analytics session expired; create a new analytics session', 409);
  }
  session.customerId = new mongoose.Types.ObjectId(customerId);
  session.lastActivityAt = new Date();
  await session.save();
};

const createBackendOrderEvent = async (input: {
  attribution: any;
  eventName: 'order_placed' | 'order_fulfilled';
  occurredAt: Date;
  dedupeKey: string;
  properties: Record<string, unknown>;
}): Promise<void> => {
  const {attribution, eventName, occurredAt, dedupeKey, properties} = input;
  try {
    await AnalyticsEvent.create({
      schemaVersion: 1,
      eventId: randomUUID(),
      dedupeKey,
      eventName,
      occurredAt,
      receivedAt: new Date(),
      analyticsSessionId: attribution.analyticsSessionId,
      anonymousId: attribution.anonymousId,
      customerId: attribution.customerId,
      source: 'customer_app',
      platform: attribution.platform,
      appVersion: attribution.appVersion,
      outletId: attribution.outletId,
      // Keep the exact checkout attempt attached to backend-confirmed order
      // events so the report can distinguish normal-cart and existing-cart
      // order outcomes without trusting a client-generated order event.
      properties: {
        ...properties,
        ...(typeof attribution.checkoutAttemptId === 'string' && attribution.checkoutAttemptId
          ? {checkoutAttemptId: attribution.checkoutAttemptId}
          : {}),
      },
    });
  } catch (error: any) {
    if (error?.code === 11000) return;
    throw error;
  }
};

const createFulfilledEventForAttribution = async (
  attribution: any,
  fulfilledAt: Date,
): Promise<void> => {
  await OrderAnalyticsAttribution.updateOne(
    {_id: attribution._id, fulfilledAt: null},
    {$set: {fulfilledAt}},
  );
  await createBackendOrderEvent({
    attribution,
    eventName: 'order_fulfilled',
    occurredAt: fulfilledAt,
    dedupeKey: `order_fulfilled:${String(attribution.orderObjectId)}`,
    properties: {
      orderId: attribution.orderId,
      fulfilmentMode: attribution.fulfillmentMode,
    },
  });
};

export const saveVerifiedCustomerOrderAttribution = async (input: {
  orderId: string;
  analyticsSessionId: string;
  anonymousId: string;
  sessionStartedAt: string;
  checkoutStartedAt: string;
  checkoutAttemptId: string;
  platform: 'android' | 'ios';
  appVersion: string;
  customerId: string;
}): Promise<{created: boolean; alreadyFulfilled: boolean}> => {
  if (!isAnalyticsEnabled()) return {created: false, alreadyFulfilled: false};
  const cleanOrderId = requiredString(input.orderId, 'orderId', 120);
  const cleanSessionId = assertUuid(input.analyticsSessionId, 'analyticsSessionId');
  const cleanAnonymousId = assertUuid(input.anonymousId, 'anonymousId');
  const startedAt = validIsoDate(input.sessionStartedAt, 'sessionStartedAt');
  const checkoutStartedAt = validIsoDate(input.checkoutStartedAt, 'checkoutStartedAt');
  const checkoutAttemptId = assertUuid(input.checkoutAttemptId, 'checkoutAttemptId');
  if (checkoutStartedAt.getTime() < startedAt.getTime()) {
    throw new AnalyticsInputError('Checkout attempt cannot start before its analytics session', 409);
  }
  if (!mongoose.isValidObjectId(input.customerId)) throw new AnalyticsInputError('Customer identity is invalid', 401);
  if (input.platform !== 'android' && input.platform !== 'ios') throw new AnalyticsInputError('platform is invalid');
  const appVersion = requiredString(input.appVersion, 'appVersion', 80);

  const order = await Order.findOne({
    orderId: cleanOrderId,
    source: 'customer_app',
    customerId: new mongoose.Types.ObjectId(input.customerId),
  });
  if (!order) throw new AnalyticsInputError('Customer App order not found', 404);
  if (!order.outletId || !mongoose.isValidObjectId(String(order.outletId))) {
    throw new AnalyticsInputError('Order outlet could not be verified', 409);
  }
  const verifiedOrderOutletId = new mongoose.Types.ObjectId(String(order.outletId));
  if (!(await Outlet.exists({_id: verifiedOrderOutletId}))) {
    throw new AnalyticsInputError('Order outlet does not exist', 409);
  }
  if (order.fulfillmentType !== 'delivery' && order.fulfillmentType !== 'takeaway') {
    throw new AnalyticsInputError('Customer App order fulfillment mode could not be verified', 409);
  }
  if (order.paymentMethod !== 'cash' && order.paymentMethod !== 'upi') {
    throw new AnalyticsInputError('Customer App order payment method could not be verified', 409);
  }

  const existingSession = await AnalyticsSession.findOne({analyticsSessionId: cleanSessionId});
  if (existingSession && existingSession.anonymousId !== cleanAnonymousId) {
    throw new AnalyticsInputError('Analytics session identity mismatch', 409);
  }
  const sessionLastActivityAt = existingSession && Number.isFinite(new Date(existingSession.lastActivityAt).getTime())
    ? new Date(existingSession.lastActivityAt)
    : startedAt;

  let verifiedPaymentAttemptId: string | undefined;
  let attributionActivityAt = order.createdAt;
  if (order.paymentMethod === 'upi') {
    // Resolve the real attempt server-side from the already verified order.
    // This remains reliable even when the Customer App clears its local UPI
    // attempt immediately after its success callback.
    const paymentAttempt = await PaymentAttempt.findOne({
      customerId: order.customerId,
      orderId: order._id,
      status: 'SUCCESS',
    }).select({attemptId: 1, createdAt: 1}).lean();
    if (!paymentAttempt) {
      throw new AnalyticsInputError('UPI payment attempt could not be verified for this order', 409);
    }
    verifiedPaymentAttemptId = paymentAttempt.attemptId;
    attributionActivityAt = paymentAttempt.createdAt ?? order.createdAt;
  }

  // Bind attribution to the exact Checkout attempt captured by the Customer
  // App. COD order creation and the server-verified UPI PaymentAttempt are the
  // real attempt timestamps; a pending UPI attempt may complete much later, but
  // its attempt itself must have started within the Checkout's 30-minute window.
  const attemptAgeFromCheckout = attributionActivityAt.getTime() - checkoutStartedAt.getTime();
  if (
    attemptAgeFromCheckout < -5 * 60 * 1000 ||
    attemptAgeFromCheckout >= SESSION_INACTIVITY_TIMEOUT_MS ||
    attributionActivityAt.getTime() - sessionLastActivityAt.getTime() >= SESSION_INACTIVITY_TIMEOUT_MS
  ) {
    throw new AnalyticsInputError('Checkout session expired before this order attempt began', 409);
  }
  if (!existingSession) {
    await AnalyticsSession.create({
      analyticsSessionId: cleanSessionId,
      anonymousId: cleanAnonymousId,
      customerId: new mongoose.Types.ObjectId(input.customerId),
      startedAt,
      // Preserve the checkout session's original inactivity boundary; a late
      // order attribution must not resurrect or extend an expired session.
      lastActivityAt: startedAt,
      source: 'customer_app',
      platform: input.platform,
      appVersion,
      outletId: verifiedOrderOutletId,
    });
  } else {
    existingSession.customerId = new mongoose.Types.ObjectId(input.customerId);
    // Order attribution is linked to this immutable original session, but it
    // is not a new browsing activity and must not reset the 30-minute timeout.
    existingSession.outletId = verifiedOrderOutletId;
    await existingSession.save();
  }

  const prior = await OrderAnalyticsAttribution.findOne({orderObjectId: order._id});
  if (prior) {
    // Never replace the original checkout session on an attribution retry.
    // Re-issue idempotent events so transient event-write failures are recoverable.
    await createBackendOrderEvent({
      attribution: prior,
      eventName: 'order_placed',
      occurredAt: prior.placedAt,
      dedupeKey: `order_placed:${String(prior.orderObjectId)}`,
      properties: {
        orderId: prior.orderId,
        fulfilmentMode: prior.fulfillmentMode,
        paymentMethod: prior.paymentMethod,
      },
    });
    if (order.orderStatus === 'completed' && order.completedAt) {
      await createFulfilledEventForAttribution(prior, order.completedAt);
    }
    return {created: false, alreadyFulfilled: Boolean(prior.fulfilledAt) || order.orderStatus === 'completed'};
  }

  let attribution;
  try {
    attribution = await OrderAnalyticsAttribution.create({
      orderObjectId: order._id,
      orderId: order.orderId,
      analyticsSessionId: cleanSessionId,
      anonymousId: cleanAnonymousId,
      checkoutAttemptId,
      ...(verifiedPaymentAttemptId ? {paymentAttemptId: verifiedPaymentAttemptId} : {}),
      customerId: new mongoose.Types.ObjectId(input.customerId),
      outletId: verifiedOrderOutletId,
      source: 'customer_app',
      fulfillmentMode: order.fulfillmentType,
      paymentMethod: order.paymentMethod,
      placedAt: order.createdAt,
      fulfilledAt: order.orderStatus === 'completed' ? order.completedAt ?? null : null,
      platform: input.platform,
      appVersion,
    });
  } catch (error: any) {
    if (error?.code !== 11000) throw error;
    const racedAttribution = await OrderAnalyticsAttribution.findOne({orderObjectId: order._id});
    if (!racedAttribution) throw error;
    await createBackendOrderEvent({
      attribution: racedAttribution,
      eventName: 'order_placed',
      occurredAt: racedAttribution.placedAt,
      dedupeKey: `order_placed:${String(racedAttribution.orderObjectId)}`,
      properties: {
        orderId: racedAttribution.orderId,
        fulfilmentMode: racedAttribution.fulfillmentMode,
        paymentMethod: racedAttribution.paymentMethod,
      },
    });
    if (order.orderStatus === 'completed' && order.completedAt) {
      await createFulfilledEventForAttribution(racedAttribution, order.completedAt);
    }
    return {created: false, alreadyFulfilled: Boolean(racedAttribution.fulfilledAt) || order.orderStatus === 'completed'};
  }

  await createBackendOrderEvent({
    attribution,
    eventName: 'order_placed',
    occurredAt: order.createdAt,
    dedupeKey: `order_placed:${String(order._id)}`,
    properties: {
      orderId: order.orderId,
      fulfilmentMode: attribution.fulfillmentMode,
      paymentMethod: attribution.paymentMethod,
    },
  });

  if (order.orderStatus === 'completed' && order.completedAt) {
    await createFulfilledEventForAttribution(attribution, order.completedAt);
  }
  return {created: true, alreadyFulfilled: order.orderStatus === 'completed'};
};

/** Invoked only after the operational completion write has committed. */
export const observeCustomerOrderFulfillment = async (orderLike: any): Promise<void> => {
  if (!isAnalyticsEnabled()) return;
  try {
    if (
      !orderLike ||
      orderLike.source !== 'customer_app' ||
      orderLike.orderStatus !== 'completed' ||
      !orderLike._id
    ) return;
    const attribution = await OrderAnalyticsAttribution.findOne({orderObjectId: orderLike._id});
    if (!attribution) return;
    const fulfilledAt = orderLike.completedAt ? new Date(orderLike.completedAt) : new Date();
    await createFulfilledEventForAttribution(attribution, fulfilledAt);
  } catch (error) {
    // Observer is deliberately isolated from payment/order status success.
    console.error('[ANALYTICS] Order fulfillment observer failed:', error);
  }
};

const getIndiaDateKey = (date: Date): string => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);

const buildDateKeys = (startAt: Date, endAt: Date): string[] => {
  const result: string[] = [];
  const start = getIndiaDateKey(startAt);
  const lastInstant = new Date(Math.max(startAt.getTime(), endAt.getTime() - 1));
  const last = getIndiaDateKey(lastInstant);
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = last.split('-').map(Number);
  const cursor = Date.UTC(sy, sm - 1, sd);
  const endSerial = Date.UTC(ey, em - 1, ed);
  for (let serial = cursor; serial <= endSerial; serial += 86_400_000) {
    result.push(new Date(serial).toISOString().slice(0, 10));
  }
  return result;
};

const MAX_FUNNEL_REPORT_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface FunnelReportQuery {
  preset: MyFeedPreset;
  outletId: string | null;
  customStartDate?: string;
  customEndDate?: string;
}

/**
 * Performs session-cohort and event rollups inside MongoDB. Node receives only
 * one compact summary per report, plus at most one record per calendar day.
 */
export const getFunnelReport = async (query: FunnelReportQuery) => {
  if (!isAnalyticsEnabled()) throw new AnalyticsInputError('Customer analytics is disabled', 503);
  const periods = buildMyFeedDatePeriods(query.preset, new Date(), query.customStartDate, query.customEndDate);
  const {startAt, endAt, label} = periods.current;
  const dayCount = Math.ceil((endAt.getTime() - startAt.getTime()) / DAY_MS);
  if (!Number.isFinite(dayCount) || dayCount < 0 || dayCount > MAX_FUNNEL_REPORT_DAYS) {
    throw new AnalyticsInputError(`Funnel reporting range cannot exceed ${MAX_FUNNEL_REPORT_DAYS} days`);
  }

  const wantedOutlet = query.outletId
    ? new mongoose.Types.ObjectId(query.outletId)
    : null;
  const analyticsEventCollection = AnalyticsEvent.collection.name;
  const analyticsSessionCollection = AnalyticsSession.collection.name;
  const orderAttributionCollection = OrderAnalyticsAttribution.collection.name;
  const eventMatch: QueryFilter<IAnalyticsEvent> = wantedOutlet
    ? {outletId: wantedOutlet}
    : {};

  // Progressive count/diagnostic aggregations are opt-in because they scan
  // supporting collections beyond the normal report rollups. Missing env
  // configuration is deliberately treated as disabled.
  const diagnosticsEnabled = isAnalyticsDiagnosticsEnabled();
  const funnelDiagnostics: {
    diagnosticsEnabled: boolean;
    databaseName: string | null;
    sessionCollection: string | null;
    eventCollection: string | null;
    outletFiltered: boolean;
    outletSuffix: string | null;
    periodStartAt: string;
    periodEndAt: string;
    totalStoredEvents: number | null;
    eventsInSelectedPeriod: number | null;
    eventsInSelectedPeriodAndOutlet: number | null;
    distinctSessionsInSelectedPeriodAndOutlet: number | null;
    validFunnelStageEventsInSelectedPeriodAndOutlet: number | null;
    sessionsStartedInSelectedPeriod: number | null;
    sessionsStartedInSelectedPeriodWithOutlet: number | null;
    sessionsReachingStagesInSelectedStartCohort: number | null;
    eventNameCounts: Array<{eventName: string; count: number}> | null;
  } = {
    diagnosticsEnabled,
    databaseName: diagnosticsEnabled ? (mongoose.connection.name || 'unknown') : null,
    sessionCollection: diagnosticsEnabled ? AnalyticsSession.collection.name : null,
    eventCollection: diagnosticsEnabled ? AnalyticsEvent.collection.name : null,
    outletFiltered: Boolean(wantedOutlet),
    outletSuffix: query.outletId ? query.outletId.slice(-4) : null,
    periodStartAt: startAt.toISOString(),
    periodEndAt: endAt.toISOString(),
    totalStoredEvents: null,
    eventsInSelectedPeriod: null,
    eventsInSelectedPeriodAndOutlet: null,
    distinctSessionsInSelectedPeriodAndOutlet: null,
    validFunnelStageEventsInSelectedPeriodAndOutlet: null,
    sessionsStartedInSelectedPeriod: null,
    sessionsStartedInSelectedPeriodWithOutlet: null,
    sessionsReachingStagesInSelectedStartCohort: null,
    eventNameCounts: null,
  };

  if (diagnosticsEnabled) {
    const customerEventDateMatch: QueryFilter<IAnalyticsEvent> = {
      source: 'customer_app',
      occurredAt: {$gte: startAt, $lt: endAt},
    };
    const customerEventOutletMatch: QueryFilter<IAnalyticsEvent> = {...customerEventDateMatch, ...eventMatch};
    const funnelStageEventMatch: QueryFilter<IAnalyticsEvent> = {
      ...customerEventOutletMatch,
      eventName: {$in: STAGE_EVENTS},
    };
    const [
      totalStoredEvents,
      eventsInSelectedPeriod,
      eventsInSelectedPeriodAndOutlet,
      distinctSessionsInSelectedPeriodAndOutlet,
      validFunnelStageEventsInSelectedPeriodAndOutlet,
      sessionsStartedInSelectedPeriod,
      sessionsStartedInSelectedPeriodWithOutlet,
      eventNameCounts,
    ] = await Promise.all([
      AnalyticsEvent.countDocuments({source: 'customer_app'}),
      AnalyticsEvent.countDocuments(customerEventDateMatch),
      AnalyticsEvent.countDocuments(customerEventOutletMatch),
      AnalyticsEvent.aggregate([
        {$match: customerEventOutletMatch},
        {$group: {_id: '$analyticsSessionId'}},
        {$count: 'count'},
      ]),
      AnalyticsEvent.countDocuments(funnelStageEventMatch),
      AnalyticsSession.countDocuments({startedAt: {$gte: startAt, $lt: endAt}}),
      AnalyticsSession.countDocuments({
        startedAt: {$gte: startAt, $lt: endAt},
        ...(wantedOutlet ? {outletId: wantedOutlet} : {}),
      }),
      AnalyticsEvent.aggregate([
        {$match: customerEventOutletMatch},
        {$group: {_id: '$eventName', count: {$sum: 1}}},
        {$sort: {_id: 1}},
      ]),
    ]);
    Object.assign(funnelDiagnostics, {
      databaseName: mongoose.connection.name || 'unknown',
      sessionCollection: AnalyticsSession.collection.name,
      eventCollection: AnalyticsEvent.collection.name,
      totalStoredEvents,
      eventsInSelectedPeriod,
      eventsInSelectedPeriodAndOutlet,
      distinctSessionsInSelectedPeriodAndOutlet: Number(distinctSessionsInSelectedPeriodAndOutlet[0]?.count ?? 0),
      validFunnelStageEventsInSelectedPeriodAndOutlet,
      sessionsStartedInSelectedPeriod,
      sessionsStartedInSelectedPeriodWithOutlet,
      eventNameCounts: eventNameCounts.map((row: { _id: string; count: number }) => ({eventName: row._id, count: row.count})),
    });
  } else {
    console.info('[ANALYTICS] funnel_diagnostics_disabled', {
      flag: 'ANALYTICS_DIAGNOSTICS_ENABLED',
      diagnosticsEnabled: false,
    });
  }

  const cohortRollup = await AnalyticsSession.aggregate([
    {$match: {startedAt: {$gte: startAt, $lt: endAt}}},
    {
      $lookup: {
        from: analyticsEventCollection,
        let: {cohortSessionId: '$analyticsSessionId'},
        pipeline: [
          {
            $match: {
              $expr: {$eq: ['$analyticsSessionId', '$$cohortSessionId']},
              ...eventMatch,
            },
          },
          {$sort: {occurredAt: 1, _id: 1}},
          {
            $group: {
              _id: null,
              totalTrackedEvents: {$sum: 1},
              appOpenEvents: {$sum: {$cond: [{$eq: ['$eventName', 'app_open']}, 1, 0]}},
              homeImpressions: {$sum: {$cond: [{$eq: ['$eventName', 'home_impression']}, 1, 0]}},
              bannerImpressions: {$sum: {$cond: [{$eq: ['$eventName', 'banner_impression']}, 1, 0]}},
              productImpressions: {$sum: {$cond: [{$eq: ['$eventName', 'item_impression']}, 1, 0]}},
              menuOpenEvents: {$sum: {$cond: [{$eq: ['$eventName', 'menu_opened']}, 1, 0]}},
              addToCartEvents: {$sum: {$cond: [{$eq: ['$eventName', 'add_to_cart']}, 1, 0]}},
              checkoutStartedEvents: {
                $sum: {
                  $cond: [
                    {$and: [
                      {$eq: ['$eventName', 'checkout_started']},
                      {$ne: ['$properties.cartOrigin', 'existing_cart']},
                    ]},
                    1,
                    0,
                  ],
                },
              },
              existingCartCheckoutEvents: {
                $sum: {
                  $cond: [
                    {$and: [
                      {$eq: ['$eventName', 'checkout_started']},
                      {$eq: ['$properties.cartOrigin', 'existing_cart']},
                    ]},
                    1,
                    0,
                  ],
                },
              },
              orderPlacedEvents: {$sum: {$cond: [{$eq: ['$eventName', 'order_placed']}, 1, 0]}},
              orderFulfilledEvents: {$sum: {$cond: [{$eq: ['$eventName', 'order_fulfilled']}, 1, 0]}},
              stageSequenceWithNulls: {
                $push: {
                  $cond: [
                    {$in: ['$eventName', STAGE_EVENTS]},
                    {
                      eventName: '$eventName',
                      cartOrigin: '$properties.cartOrigin',
                      checkoutAttemptId: '$properties.checkoutAttemptId',
                    },
                    null,
                  ],
                },
              },
            },
          },
          {
            $project: {
              totalTrackedEvents: 1,
              appOpenEvents: 1,
              homeImpressions: 1,
              bannerImpressions: 1,
              productImpressions: 1,
              menuOpenEvents: 1,
              addToCartEvents: 1,
              checkoutStartedEvents: 1,
              existingCartCheckoutEvents: 1,
              orderPlacedEvents: 1,
              orderFulfilledEvents: 1,
              stageSequence: {
                $filter: {
                  input: '$stageSequenceWithNulls',
                  as: 'eventName',
                  cond: {$ne: ['$$eventName', null]},
                },
              },
            },
          },
        ],
        as: 'eventRollup',
      },
    },
    // Sessions with no matching event at the selected event-time outlet are
    // excluded from the active funnel cohort, matching the previous report.
    {$unwind: '$eventRollup'},
    {
      $addFields: {
        stageProgress: {
          $reduce: {
            input: '$eventRollup.stageSequence',
            initialValue: {
              next: 0,
              reached: [],
              primaryCheckoutAttemptId: null,
              existingCartCheckoutAttemptIds: [],
              existingCartCheckoutSeen: false,
            },
            in: {
              $let: {
                vars: {
                  expectedEvent: {$arrayElemAt: [STAGE_EVENTS, '$$value.next']},
                  existingCartCheckout: {
                    $and: [
                      {$eq: ['$$this.eventName', 'checkout_started']},
                      {$eq: ['$$this.cartOrigin', 'existing_cart']},
                    ],
                  },
                  existingCartOrderEvent: {
                    $and: [
                      {$in: ['$$this.eventName', ['order_placed', 'order_fulfilled']]},
                      {$in: [
                        {$ifNull: ['$$this.checkoutAttemptId', '']},
                        '$$value.existingCartCheckoutAttemptIds',
                      ]},
                    ],
                  },
                  primaryAttemptMatches: {
                    $or: [
                      {$not: [{$in: ['$$value.next', [4, 5]]}]},
                      {$eq: [{$ifNull: ['$$this.checkoutAttemptId', null]}, null]},
                      {$eq: [{$ifNull: ['$$value.primaryCheckoutAttemptId', null]}, null]},
                      {$eq: ['$$this.checkoutAttemptId', '$$value.primaryCheckoutAttemptId']},
                    ],
                  },
                },
                in: {
                  $cond: [
                    '$$existingCartCheckout',
                    {
                      next: '$$value.next',
                      reached: '$$value.reached',
                      primaryCheckoutAttemptId: '$$value.primaryCheckoutAttemptId',
                      existingCartCheckoutAttemptIds: {
                        $setUnion: [
                          '$$value.existingCartCheckoutAttemptIds',
                          {
                            $cond: [
                              {
                                $and: [
                                  {$ne: [{$ifNull: ['$$this.checkoutAttemptId', null]}, null]},
                                  {$ne: ['$$this.checkoutAttemptId', '']},
                                ],
                              },
                              ['$$this.checkoutAttemptId'],
                              [],
                            ],
                          },
                        ],
                      },
                      existingCartCheckoutSeen: true,
                    },
                    {
                      $cond: [
                        '$$existingCartOrderEvent',
                        '$$value',
                        {
                          $cond: [
                            {
                              $and: [
                                {$eq: ['$$this.eventName', '$$expectedEvent']},
                                '$$primaryAttemptMatches',
                              ],
                            },
                            {
                              next: {$add: ['$$value.next', 1]},
                              reached: {$concatArrays: ['$$value.reached', [true]]},
                              primaryCheckoutAttemptId: {
                                $cond: [
                                  {$eq: ['$$this.eventName', 'checkout_started']},
                                  {$ifNull: ['$$this.checkoutAttemptId', null]},
                                  '$$value.primaryCheckoutAttemptId',
                                ],
                              },
                              existingCartCheckoutAttemptIds: '$$value.existingCartCheckoutAttemptIds',
                              existingCartCheckoutSeen: '$$value.existingCartCheckoutSeen',
                            },
                            '$$value',
                          ],
                        },
                      ],
                    },
                  ],
                },
              },
            },
          },
        },
        sessionStartDate: {
          $dateToString: {format: '%Y-%m-%d', date: '$startedAt', timezone: 'Asia/Kolkata'},
        },
      },
    },
    {
      $lookup: {
        from: orderAttributionCollection,
        let: {
          cohortSessionId: '$analyticsSessionId',
          existingCartAttemptIds: '$stageProgress.existingCartCheckoutAttemptIds',
        },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  {$eq: ['$analyticsSessionId', '$$cohortSessionId']},
                  {$in: ['$checkoutAttemptId', '$$existingCartAttemptIds']},
                  ...(wantedOutlet ? [{$eq: ['$outletId', wantedOutlet]}] : []),
                ],
              },
            },
          },
          // One attribution per order is the source of truth for successful
          // order placement and customer handover, including historical events
          // that predate checkoutAttemptId being copied onto event properties.
          {$group: {_id: '$orderObjectId', fulfilledAt: {$max: '$fulfilledAt'}}},
        ],
        as: 'existingCartOrderAttributions',
      },
    },
    {
      $addFields: {
        existingCartOrdersPlaced: {$size: '$existingCartOrderAttributions'},
        existingCartOrdersFulfilled: {
          $size: {
            $filter: {
              input: '$existingCartOrderAttributions',
              as: 'existingCartOrder',
              cond: {$ne: ['$$existingCartOrder.fulfilledAt', null]},
            },
          },
        },
      },
    },
    {
      $lookup: {
        from: analyticsSessionCollection,
        let: {cohortAnonymousId: '$anonymousId'},
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  {$eq: ['$anonymousId', '$$cohortAnonymousId']},
                  {$ne: ['$customerId', null]},
                ],
              },
            },
          },
          {$group: {_id: '$customerId'}},
          // Two distinct customer IDs are enough to mark the identity as
          // ambiguous; loading further linked sessions adds no report value.
          {$limit: 2},
        ],
        as: 'linkedCustomers',
      },
    },
    {
      $addFields: {
        resolvedCustomerId: {
          $cond: [
            {$ne: ['$customerId', null]},
            '$customerId',
            {
              $cond: [
                {$eq: [{$size: '$linkedCustomers'}, 1]},
                {$arrayElemAt: ['$linkedCustomers._id', 0]},
                null,
              ],
            },
          ],
        },
      },
    },
    {
      $addFields: {
        visitorKey: {
          $cond: [
            {$ne: ['$resolvedCustomerId', null]},
            {$concat: ['customer:', {$toString: '$resolvedCustomerId'}]},
            {$concat: ['anonymous:', '$anonymousId']},
          ],
        },
        stageOne: {$cond: [{$eq: [{$arrayElemAt: ['$stageProgress.reached', 0]}, true]}, 1, 0]},
        stageTwo: {$cond: [{$eq: [{$arrayElemAt: ['$stageProgress.reached', 1]}, true]}, 1, 0]},
        stageThree: {$cond: [{$eq: [{$arrayElemAt: ['$stageProgress.reached', 2]}, true]}, 1, 0]},
        stageFour: {$cond: [{$eq: [{$arrayElemAt: ['$stageProgress.reached', 3]}, true]}, 1, 0]},
        stageFive: {$cond: [{$eq: [{$arrayElemAt: ['$stageProgress.reached', 4]}, true]}, 1, 0]},
        stageSix: {$cond: [{$eq: [{$arrayElemAt: ['$stageProgress.reached', 5]}, true]}, 1, 0]},
      },
    },
    {
      $facet: {
        summary: [
          {
            $group: {
              _id: null,
              funnelSessions: {$sum: 1},
              uniqueVisitors: {$addToSet: '$visitorKey'},
              authenticatedCustomerIds: {
                $addToSet: {
                  $cond: [{$ne: ['$resolvedCustomerId', null]}, {$toString: '$resolvedCustomerId'}, null],
                },
              },
              anonymousInstallationIds: {
                $addToSet: {
                  $cond: [{$eq: ['$resolvedCustomerId', null]}, '$anonymousId', null],
                },
              },
              totalTrackedEvents: {$sum: '$eventRollup.totalTrackedEvents'},
              totalBannerImpressions: {$sum: '$eventRollup.bannerImpressions'},
              totalProductImpressions: {$sum: '$eventRollup.productImpressions'},
              uniqueBannerSessions: {$sum: {$cond: [{$gt: ['$eventRollup.bannerImpressions', 0]}, 1, 0]}},
              uniqueProductSessions: {$sum: {$cond: [{$gt: ['$eventRollup.productImpressions', 0]}, 1, 0]}},
              appOpenEvents: {$sum: '$eventRollup.appOpenEvents'},
              totalHomeImpressions: {$sum: '$eventRollup.homeImpressions'},
              uniqueHomeSessions: {$sum: {$cond: [{$gt: ['$eventRollup.homeImpressions', 0]}, 1, 0]}},
              existingCartCheckoutEvents: {$sum: '$eventRollup.existingCartCheckoutEvents'},
              existingCartCheckoutSessions: {$sum: {$cond: ['$stageProgress.existingCartCheckoutSeen', 1, 0]}},
              currentSessionCartCheckoutSessions: {$sum: '$stageFour'},
              existingCartOrdersPlaced: {$sum: '$existingCartOrdersPlaced'},
              existingCartOrdersFulfilled: {$sum: '$existingCartOrdersFulfilled'},
              stageAppOpenEvents: {$sum: '$eventRollup.appOpenEvents'},
              stageMenuOpenEvents: {$sum: '$eventRollup.menuOpenEvents'},
              stageAddToCartEvents: {$sum: '$eventRollup.addToCartEvents'},
              stageCheckoutStartedEvents: {$sum: '$eventRollup.checkoutStartedEvents'},
              stageOrderPlacedEvents: {$sum: '$eventRollup.orderPlacedEvents'},
              stageOrderFulfilledEvents: {$sum: '$eventRollup.orderFulfilledEvents'},
              stageAppOpenSessions: {$sum: '$stageOne'},
              stageMenuOpenSessions: {$sum: '$stageTwo'},
              stageAddToCartSessions: {$sum: '$stageThree'},
              stageCheckoutStartedSessions: {$sum: '$stageFour'},
              stageOrderPlacedSessions: {$sum: '$stageFive'},
              stageOrderFulfilledSessions: {$sum: '$stageSix'},
            },
          },
          {
            $project: {
              _id: 0,
              funnelSessions: 1,
              uniqueReach: {$size: '$uniqueVisitors'},
              authenticatedUniqueCustomers: {$size: {$setDifference: ['$authenticatedCustomerIds', [null]]}},
              anonymousUniqueInstallations: {$size: {$setDifference: ['$anonymousInstallationIds', [null]]}},
              totalTrackedEvents: 1,
              totalBannerImpressions: 1,
              totalProductImpressions: 1,
              uniqueBannerSessions: 1,
              uniqueProductSessions: 1,
              appOpenEvents: 1,
              totalHomeImpressions: 1,
              uniqueHomeSessions: 1,
              existingCartCheckoutEvents: 1,
              existingCartCheckoutSessions: 1,
              currentSessionCartCheckoutSessions: 1,
              existingCartOrdersPlaced: 1,
              existingCartOrdersFulfilled: 1,
              stageEventTotals: [
                '$stageAppOpenEvents',
                '$stageMenuOpenEvents',
                '$stageAddToCartEvents',
                '$stageCheckoutStartedEvents',
                '$stageOrderPlacedEvents',
                '$stageOrderFulfilledEvents',
              ],
              stageSessionTotals: [
                '$stageAppOpenSessions',
                '$stageMenuOpenSessions',
                '$stageAddToCartSessions',
                '$stageCheckoutStartedSessions',
                '$stageOrderPlacedSessions',
                '$stageOrderFulfilledSessions',
              ],
            },
          },
        ],
        dailySessions: [
          {
            $group: {
              _id: '$sessionStartDate',
              sessions: {$sum: 1},
              visitors: {$addToSet: '$visitorKey'},
            },
          },
          {$project: {_id: 0, date: '$_id', sessions: 1, reach: {$size: '$visitors'}}},
          {$sort: {date: 1}},
        ],
      },
    },
  ]).allowDiskUse(true);

  const rollup = cohortRollup[0] ?? {summary: [], dailySessions: []};
  const summary = rollup.summary?.[0] ?? {
    funnelSessions: 0,
    uniqueReach: 0,
    authenticatedUniqueCustomers: 0,
    anonymousUniqueInstallations: 0,
    totalTrackedEvents: 0,
    totalBannerImpressions: 0,
    totalProductImpressions: 0,
    uniqueBannerSessions: 0,
    uniqueProductSessions: 0,
    appOpenEvents: 0,
    totalHomeImpressions: 0,
    uniqueHomeSessions: 0,
    existingCartCheckoutEvents: 0,
    existingCartCheckoutSessions: 0,
    currentSessionCartCheckoutSessions: 0,
    existingCartOrdersPlaced: 0,
    existingCartOrdersFulfilled: 0,
    stageEventTotals: [0, 0, 0, 0, 0, 0],
    stageSessionTotals: [0, 0, 0, 0, 0, 0],
  };

  if (diagnosticsEnabled) {
    funnelDiagnostics.sessionsReachingStagesInSelectedStartCohort = Number(summary.funnelSessions) || 0;
    console.info('[ANALYTICS] funnel_filter_diagnostics', funnelDiagnostics);
  }

  // DAU uses event-date boundaries (Asia/Kolkata), including sessions that
  // started before the selected cohort window. Aggregation returns only one
  // visitor count per day rather than transferring raw events to Node.
  const dailyActiveRollup = await AnalyticsEvent.aggregate([
    {
      $match: {
        source: 'customer_app',
        occurredAt: {$gte: startAt, $lt: endAt},
        ...(wantedOutlet ? {outletId: wantedOutlet} : {}),
      },
    },
    {
      $lookup: {
        from: analyticsSessionCollection,
        localField: 'analyticsSessionId',
        foreignField: 'analyticsSessionId',
        as: 'sourceSession',
      },
    },
    {$unwind: '$sourceSession'},
    {
      $lookup: {
        from: analyticsSessionCollection,
        let: {activityAnonymousId: '$anonymousId'},
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  {$eq: ['$anonymousId', '$$activityAnonymousId']},
                  {$ne: ['$customerId', null]},
                ],
              },
            },
          },
          {$group: {_id: '$customerId'}},
          {$limit: 2},
        ],
        as: 'linkedCustomers',
      },
    },
    {
      $addFields: {
        resolvedCustomerId: {
          $ifNull: [
            '$customerId',
            {
              $ifNull: [
                '$sourceSession.customerId',
                {
                  $cond: [
                    {$eq: [{$size: '$linkedCustomers'}, 1]},
                    {$arrayElemAt: ['$linkedCustomers._id', 0]},
                    null,
                  ],
                },
              ],
            },
          ],
        },
        activityDate: {
          $dateToString: {format: '%Y-%m-%d', date: '$occurredAt', timezone: 'Asia/Kolkata'},
        },
      },
    },
    {
      $addFields: {
        visitorKey: {
          $cond: [
            {$ne: ['$resolvedCustomerId', null]},
            {$concat: ['customer:', {$toString: '$resolvedCustomerId'}]},
            {$concat: ['anonymous:', '$anonymousId']},
          ],
        },
      },
    },
    {$group: {_id: {date: '$activityDate', visitor: '$visitorKey'}}},
    {$group: {_id: '$_id.date', dailyActiveUsers: {$sum: 1}}},
    {$sort: {_id: 1}},
  ]).allowDiskUse(true);

  const days = buildDateKeys(startAt, endAt);
  const activeByDate = new Map<string, number>(
    dailyActiveRollup.map((entry: any) => [String(entry._id), Number(entry.dailyActiveUsers) || 0]),
  );
  const sessionByDate = new Map<string, {sessions: number; reach: number}>(
    (rollup.dailySessions ?? []).map((entry: any) => [String(entry.date), {
      sessions: Number(entry.sessions) || 0,
      reach: Number(entry.reach) || 0,
    }]),
  );

  const stageTotals = summary.stageEventTotals as number[];
  const stageSessions = summary.stageSessionTotals as number[];
  const stages = STAGE_EVENTS.map((eventName, index) => {
    const previous = index > 0 ? stageSessions[index - 1] : null;
    const reached = stageSessions[index] ?? 0;
    const dropOff = previous === null ? 0 : Math.max(0, previous - reached);
    return {
      key: eventName,
      label: STAGE_LABELS[index],
      totalEvents: stageTotals[index] ?? 0,
      uniqueSessions: reached,
      conversionPercent: previous !== null && previous > 0
        ? Number((Math.min(100, (reached / previous) * 100)).toFixed(1))
        : null,
      dropOffSessions: dropOff,
      dropOffPercent: previous !== null && previous > 0
        ? Number(((dropOff / previous) * 100).toFixed(1))
        : null,
    };
  });

  const dailyTrend = days.map(date => {
    const sessionDay = sessionByDate.get(date);
    return {
      date,
      sessions: sessionDay?.sessions ?? 0,
      reach: sessionDay?.reach ?? 0,
      dailyActiveUsers: activeByDate.get(date) ?? 0,
    };
  });

  return {
    timezone: 'Asia/Kolkata' as const,
    outletId: query.outletId,
    generatedAt: new Date().toISOString(),
    period: {preset: query.preset, startAt: startAt.toISOString(), endAt: endAt.toISOString(), label},
    diagnostics: funnelDiagnostics,
    summary: {
      funnelSessions: Number(summary.funnelSessions) || 0,
      uniqueReach: Number(summary.uniqueReach) || 0,
      authenticatedUniqueCustomers: Number(summary.authenticatedUniqueCustomers) || 0,
      anonymousUniqueInstallations: Number(summary.anonymousUniqueInstallations) || 0,
      dailyActiveUsers: days.length > 0
        ? Math.round(days.reduce((total, date) => total + (activeByDate.get(date) ?? 0), 0) / days.length)
        : 0,
      totalTrackedEvents: Number(summary.totalTrackedEvents) || 0,
      totalBannerImpressions: Number(summary.totalBannerImpressions) || 0,
      totalProductImpressions: Number(summary.totalProductImpressions) || 0,
      uniqueBannerSessions: Number(summary.uniqueBannerSessions) || 0,
      uniqueProductSessions: Number(summary.uniqueProductSessions) || 0,
      appOpenEvents: Number(summary.appOpenEvents) || 0,
      totalHomeImpressions: Number(summary.totalHomeImpressions) || 0,
      uniqueHomeSessions: Number(summary.uniqueHomeSessions) || 0,
      existingCartCheckoutEvents: Number(summary.existingCartCheckoutEvents) || 0,
      existingCartCheckoutSessions: Number(summary.existingCartCheckoutSessions) || 0,
      currentSessionCartCheckoutSessions: Number(summary.currentSessionCartCheckoutSessions) || 0,
      existingCartOrdersPlaced: Number(summary.existingCartOrdersPlaced) || 0,
      existingCartOrdersFulfilled: Number(summary.existingCartOrdersFulfilled) || 0,
    },
    stages,
    dailyTrend,
  };
};
