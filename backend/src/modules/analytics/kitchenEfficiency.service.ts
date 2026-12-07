import mongoose from 'mongoose';
import type {IOrder} from '../orders/order.model.js';
import {KitchenOrderLifecycle} from './kitchenOrderLifecycle.model.js';
import {KitchenOrderStatusHistory, type KitchenOrderAction, type KitchenOrderStatus} from './kitchenOrderStatusHistory.model.js';
import {
  buildMyFeedDatePeriods,
  type MyFeedPreset,
} from '../my-feed/myFeedDateRange.js';

type KitchenLifecycleEvent =
  | 'preparing'
  | 'ready'
  | 'handed_over'
  | 'customer_handover'
  | 'completed';

type KitchenTransitionMetadata = {
  action: KitchenOrderAction;
  previousStatus?: KitchenOrderStatus | null;
  newStatus: KitchenOrderStatus;
};

type KitchenEligibleOrder = IOrder & {
  _id: mongoose.Types.ObjectId;
  orderId: string;
  outletId: mongoose.Types.ObjectId;
  createdAt: Date;
  source?: string;
  fulfillmentType?: string;
  acceptedAt?: Date | null;
  completedAt?: Date | null;
};

const isEligibleOrder = (
  order: Partial<KitchenEligibleOrder> | null | undefined,
): order is KitchenEligibleOrder =>
  Boolean(
    order &&
    order.source === 'customer_app' &&
    (order.fulfillmentType === 'delivery' || order.fulfillmentType === 'takeaway') &&
    order._id &&
    mongoose.isValidObjectId(String(order._id)) &&
    order.orderId &&
    order.outletId &&
    mongoose.isValidObjectId(String(order.outletId)) &&
    order.createdAt instanceof Date &&
    Number.isFinite(order.createdAt.getTime()),
  );

const validDate = (value: unknown): Date | null => {
  const date = value instanceof Date ? value : value ? new Date(value as string) : null;
  return date && Number.isFinite(date.getTime()) && date.getTime() > 0 ? date : null;
};

const firstTimestampFields: Partial<Record<KitchenLifecycleEvent, string[]>> = {
  preparing: ['preparingAt'],
  ready: ['readyAt'],
  handed_over: ['handedOverAt'],
  customer_handover: ['customerHandoverAt'],
  completed: ['completedAt'],
};

/**
 * Post-success observer only. It persists a deduplicated status/action record
 * and first-write-only milestone timestamps. All persistence errors are
 * swallowed so analytics cannot change an operational order/payment result.
 */
export const observeKitchenOrderLifecycle = (
  order: Partial<KitchenEligibleOrder>,
  event: KitchenLifecycleEvent,
  occurredAt?: Date | string | null,
  transition?: KitchenTransitionMetadata,
): void => {
  void (async () => {
    try {
      if (process.env.KITCHEN_EFFICIENCY_ENABLED === 'false' || !isEligibleOrder(order)) return;
      if (event === 'handed_over' && order.fulfillmentType !== 'delivery') return;
      if (event === 'customer_handover' && !transition) return;

      const orderObjectId = new mongoose.Types.ObjectId(String(order._id));
      const outletObjectId = new mongoose.Types.ObjectId(String(order.outletId));
      const identity = {
        orderObjectId,
        orderId: order.orderId,
        outletId: outletObjectId,
        source: 'customer_app' as const,
        fulfillmentType: order.fulfillmentType as 'delivery' | 'takeaway',
        orderCreatedAt: order.createdAt,
      };
      const historyIdentity = {
        orderObjectId,
        orderId: order.orderId,
        outletId: outletObjectId,
        source: 'customer_app' as const,
        fulfillmentType: order.fulfillmentType as 'delivery' | 'takeaway',
      };

      try {
        await KitchenOrderLifecycle.updateOne(
          {orderObjectId},
          {$setOnInsert: identity},
          {upsert: true},
        );
      } catch (error) {
        if (!error || typeof error !== 'object' || (error as {code?: number}).code !== 11000) {
          throw error;
        }
      }

      // Never invent an operational timestamp here. Every caller supplies the
      // timestamp captured by the successful server-side operation. acceptOrder
      // passes acceptedAt because that same atomic write changes status to preparing;
      // direct status updates pass their own transitionAt instead.
      const eventDate = validDate(
        occurredAt ?? (event === 'completed' ? order.completedAt : null),
      );
      if (!eventDate) return;

      const derivedAction: KitchenOrderAction | undefined =
        event === 'preparing' ? 'preparing_started' :
        event === 'ready' ? 'ready' :
        event === 'handed_over' ? 'out_for_delivery' :
        event === 'customer_handover' ? transition?.action :
        event === 'completed' ? 'order_completed' :
        undefined;
      const newStatus = transition?.newStatus ?? (
        event === 'preparing' ? 'preparing' :
        event === 'ready' ? 'ready' :
        event === 'handed_over' ? 'delivery' :
        event === 'customer_handover' || event === 'completed' ? 'completed' :
        undefined
      );

      // Immutable status/action history is written before the reporting
      // snapshot, so a later summary-write failure does not erase the audit.
      if (derivedAction && newStatus) {
        const historyActions: KitchenOrderAction[] = [derivedAction];
        // Preserve the actual operational action (cash_collect / mark_complete)
        // and separately record the resulting completed status milestone.
        if (newStatus === 'completed') historyActions.push('order_completed');

        for (const action of new Set(historyActions)) {
          try {
            await KitchenOrderStatusHistory.updateOne(
              {orderObjectId, action, occurredAt: eventDate},
              {
                $setOnInsert: {
                  ...historyIdentity,
                  previousStatus: transition?.previousStatus ?? null,
                  newStatus,
                  action,
                  occurredAt: eventDate,
                },
              },
              {upsert: true},
            );
          } catch (error) {
            if (!error || typeof error !== 'object' || (error as {code?: number}).code !== 11000) {
              throw error;
            }
          }
        }
      }

      // No earlier milestones are reconstructed from legacy order fields.
      // preparingAt is written only when a genuine Preparing operation is observed.

      const set: Record<string, Date> = {};
      if (event === 'preparing') {
        set.preparingAt = eventDate;
      } else if (event === 'completed') {
        const completedAt = validDate(order.completedAt) ?? eventDate;
        set.completedAt = completedAt;
      } else {
        const field = firstTimestampFields[event]?.[0];
        if (field) set[field] = eventDate;
        if (event === 'customer_handover') {
          const completedAt = validDate(order.completedAt);
          if (completedAt) set.completedAt = completedAt;
        }
      }

      for (const [field, timestamp] of Object.entries(set)) {
        await KitchenOrderLifecycle.updateOne(
          {
            orderObjectId,
            $or: [{[field]: {$exists: false}}, {[field]: null}],
          },
          {$set: {[field]: timestamp}},
        );
      }
    } catch (error) {
      console.warn('[KITCHEN_EFFICIENCY] Lifecycle observer failed', {
        orderId: order?.orderId,
        event,
        error: error instanceof Error ? error.message : error,
      });
    }
  })();
};

export interface KitchenDurationMetric {
  averageMinutes: number | null;
  sampleSize: number;
}

export interface KitchenEfficiencyModeAggregate {
  ordersStarted: number;
  averageKitchenPreparationTime: KitchenDurationMetric;
  averageReadyToDispatchTime: KitchenDurationMetric;
  averageDispatchToCustomerHandoverTime: KitchenDurationMetric;
  averageReadyToCustomerHandoverTime: KitchenDurationMetric;
  averageReadyToPickupTime: KitchenDurationMetric;
  averagePreparingToFinalCompletionTime: KitchenDurationMetric;
}

export interface KitchenEfficiencyAggregate {
  totalEligibleOrders: number;
  averageKitchenPreparationTime: KitchenDurationMetric;
  averagePreparingToFinalCompletionTime: KitchenDurationMetric;
  delivery: KitchenEfficiencyModeAggregate;
  takeaway: KitchenEfficiencyModeAggregate;
}

export interface KitchenEfficiencyReport {
  timezone: 'Asia/Kolkata';
  outletId: string | null;
  generatedAt: string;
  period: {
    preset: MyFeedPreset;
    startAt: string;
    endAt: string;
    label: string;
  };
  comparison: {
    startAt: string;
    endAt: string;
    label: string;
    description: string;
    available: boolean;
  };
  current: KitchenEfficiencyAggregate;
  previous: KitchenEfficiencyAggregate;
}

type AggregateRow = {
  _id: 'delivery' | 'takeaway' | null;
  ordersStarted: number;
  kptSum: number;
  kptCount: number;
  readyDispatchSum: number;
  readyDispatchCount: number;
  dispatchHandoverSum: number;
  dispatchHandoverCount: number;
  readyHandoverSum: number;
  readyHandoverCount: number;
  readyPickupSum: number;
  readyPickupCount: number;
  lifecycleSum: number;
  lifecycleCount: number;
};

type FacetResult = {summary?: AggregateRow[]; byMode?: AggregateRow[]};

const durationExpression = (startField: string, endField: string) => ({
  $cond: [
    {
      $and: [
        {$eq: [{$type: `$${startField}`}, 'date']},
        {$eq: [{$type: `$${endField}`}, 'date']},
        {$gte: [`$${endField}`, `$${startField}`]},
      ],
    },
    {$divide: [{$subtract: [`$${endField}`, `$${startField}`]}, 60000]},
    null,
  ],
});

const sumIfPresent = (field: string) => ({
  $sum: {$cond: [{$ne: [`$${field}`, null]}, 1, 0]},
});

const sumMinutes = (field: string) => ({
  $sum: {$cond: [{$ne: [`$${field}`, null]}, `$${field}`, 0]},
});

const groupStage = (groupByMode: boolean) => ({
  $group: {
    _id: groupByMode ? '$fulfillmentType' : null,
    ordersStarted: {$sum: 1},
    kptSum: sumMinutes('kptMinutes'),
    kptCount: sumIfPresent('kptMinutes'),
    readyDispatchSum: sumMinutes('readyDispatchMinutes'),
    readyDispatchCount: sumIfPresent('readyDispatchMinutes'),
    dispatchHandoverSum: sumMinutes('dispatchHandoverMinutes'),
    dispatchHandoverCount: sumIfPresent('dispatchHandoverMinutes'),
    readyHandoverSum: sumMinutes('readyHandoverMinutes'),
    readyHandoverCount: sumIfPresent('readyHandoverMinutes'),
    readyPickupSum: sumMinutes('readyPickupMinutes'),
    readyPickupCount: sumIfPresent('readyPickupMinutes'),
    lifecycleSum: sumMinutes('lifecycleMinutes'),
    lifecycleCount: sumIfPresent('lifecycleMinutes'),
  },
});

const aggregateRange = async (
  startAt: Date,
  endAt: Date,
  outletId: string | null,
): Promise<{summary: AggregateRow | null; byMode: AggregateRow[]}> => {
  const match: Record<string, unknown> = {
    source: 'customer_app',
    fulfillmentType: {$in: ['delivery', 'takeaway']},
    orderCreatedAt: {$gte: startAt, $lt: endAt},
    preparingAt: {$type: 'date'},
  };
  if (outletId) match.outletId = new mongoose.Types.ObjectId(outletId);

  const pipeline: any[] = [
    {$match: match},
    {
      $addFields: {
        kptMinutes: durationExpression('preparingAt', 'readyAt'),
        readyDispatchMinutes: durationExpression('readyAt', 'handedOverAt'),
        dispatchHandoverMinutes: durationExpression('handedOverAt', 'customerHandoverAt'),
        readyHandoverMinutes: durationExpression('readyAt', 'customerHandoverAt'),
        readyPickupMinutes: {
          $cond: [
            {$eq: ['$fulfillmentType', 'takeaway']},
            durationExpression('readyAt', 'customerHandoverAt'),
            null,
          ],
        },
        lifecycleMinutes: durationExpression('preparingAt', 'completedAt'),
      },
    },
    {
      $facet: {
        summary: [groupStage(false)],
        byMode: [groupStage(true)],
      },
    },
  ];

  const [result] = await KitchenOrderLifecycle.aggregate<FacetResult>(pipeline).allowDiskUse(true);
  return {
    summary: result?.summary?.[0] ?? null,
    byMode: result?.byMode ?? [],
  };
};

const emptyRow = (mode: 'delivery' | 'takeaway' | null): AggregateRow => ({
  _id: mode,
  ordersStarted: 0,
  kptSum: 0,
  kptCount: 0,
  readyDispatchSum: 0,
  readyDispatchCount: 0,
  dispatchHandoverSum: 0,
  dispatchHandoverCount: 0,
  readyHandoverSum: 0,
  readyHandoverCount: 0,
  readyPickupSum: 0,
  readyPickupCount: 0,
  lifecycleSum: 0,
  lifecycleCount: 0,
});

const durationMetric = (sum: number, count: number): KitchenDurationMetric => ({
  averageMinutes: count > 0 ? Math.round((sum / count) * 10) / 10 : null,
  sampleSize: count,
});

const buildAggregate = (result: {summary: AggregateRow | null; byMode: AggregateRow[]}): KitchenEfficiencyAggregate => {
  const summary = result.summary ?? emptyRow(null);
  const delivery = result.byMode.find((row) => row._id === 'delivery') ?? emptyRow('delivery');
  const takeaway = result.byMode.find((row) => row._id === 'takeaway') ?? emptyRow('takeaway');
  const buildMode = (row: AggregateRow): KitchenEfficiencyModeAggregate => ({
    ordersStarted: Number(row.ordersStarted ?? 0),
    averageKitchenPreparationTime: durationMetric(row.kptSum, row.kptCount),
    averageReadyToDispatchTime: durationMetric(row.readyDispatchSum, row.readyDispatchCount),
    averageDispatchToCustomerHandoverTime: durationMetric(row.dispatchHandoverSum, row.dispatchHandoverCount),
    averageReadyToCustomerHandoverTime: durationMetric(row.readyHandoverSum, row.readyHandoverCount),
    averageReadyToPickupTime: durationMetric(row.readyPickupSum, row.readyPickupCount),
    averagePreparingToFinalCompletionTime: durationMetric(row.lifecycleSum, row.lifecycleCount),
  });
  return {
    totalEligibleOrders: Number(summary.ordersStarted ?? 0),
    averageKitchenPreparationTime: durationMetric(summary.kptSum, summary.kptCount),
    averagePreparingToFinalCompletionTime: durationMetric(summary.lifecycleSum, summary.lifecycleCount),
    delivery: buildMode(delivery),
    takeaway: buildMode(takeaway),
  };
};

export const getKitchenEfficiencyReport = async (input: {
  preset: MyFeedPreset;
  outletId: string | null;
  customStartDate?: string;
  customEndDate?: string;
  now?: Date;
}): Promise<KitchenEfficiencyReport> => {
  const periods = buildMyFeedDatePeriods(
    input.preset,
    input.now ?? new Date(),
    input.customStartDate,
    input.customEndDate,
  );

  const [currentResult, previousResult] = await Promise.all([
    aggregateRange(periods.current.startAt, periods.current.endAt, input.outletId),
    aggregateRange(periods.comparison.startAt, periods.comparison.endAt, input.outletId),
  ]);

  return {
    timezone: 'Asia/Kolkata',
    outletId: input.outletId,
    generatedAt: new Date().toISOString(),
    period: {
      preset: periods.preset,
      startAt: periods.current.startAt.toISOString(),
      endAt: periods.current.endAt.toISOString(),
      label: periods.current.label,
    },
    comparison: {
      startAt: periods.comparison.startAt.toISOString(),
      endAt: periods.comparison.endAt.toISOString(),
      label: periods.comparison.label,
      description: periods.comparisonDescription,
      available: true,
    },
    current: buildAggregate({
      summary: currentResult.summary,
      byMode: currentResult.byMode,
    }),
    previous: buildAggregate({
      summary: previousResult.summary,
      byMode: previousResult.byMode,
    }),
  };
};
