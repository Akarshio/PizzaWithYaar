import {
  buildMyFeedDatePeriods,
  type MyFeedPreset,
} from '../my-feed/myFeedDateRange.js';

export interface ServiceQualityMetricReport {
  available: boolean;
  lateOrders: number | null;
  eligibleOrders: number | null;
  ratePercent: number | null;
  expectedDeadlineBasis: string;
  reason: string | null;
}

export interface ServiceQualityReport {
  timezone: 'Asia/Kolkata';
  outletId: string | null;
  generatedAt: string;
  dataScope: 'customer_app_orders_only';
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
    reason: string;
  };
  latePreparation: ServiceQualityMetricReport;
  lateHandover: ServiceQualityMetricReport;
}

const PREPARATION_DEADLINE_BASIS =
  'Customer-communicated preparation-only expected Ready deadline compared with the actual server-recorded readyAt timestamp.';

const HANDOVER_DEADLINE_BASIS =
  'Customer-communicated expected delivery or pickup deadline compared with the actual server-recorded customerHandoverAt timestamp.';

/**
 * The current Customer App ETA implementation does not persist a customer
 * promise. Before Ready it returns preparation plus travel time; after Ready
 * it returns travel time only. Push notifications send changing minute ranges,
 * and order reads calculate a fresh countdown. None of those values is an
 * immutable, auditable deadline suitable for a late-rate denominator.
 *
 * Keep the report explicit and unavailable until a genuine customer-facing
 * deadline and its communication history are captured by an approved source.
 * This intentionally performs no order/lifecycle query and does not mutate
 * Kitchen Efficiency, operational ETA, or order data.
 */
export const getServiceQualityReport = ({
  preset,
  outletId,
  customStartDate,
  customEndDate,
}: {
  preset: MyFeedPreset;
  outletId: string | null;
  customStartDate?: string;
  customEndDate?: string;
}): ServiceQualityReport => {
  const periods = buildMyFeedDatePeriods(
    preset,
    new Date(),
    customStartDate,
    customEndDate,
  );

  return {
    timezone: 'Asia/Kolkata',
    outletId,
    generatedAt: new Date().toISOString(),
    dataScope: 'customer_app_orders_only',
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
      available: false,
      reason: 'Previous-period comparison is unavailable because no verified customer-communicated deadline history exists for either period.',
    },
    latePreparation: {
      available: false,
      lateOrders: null,
      eligibleOrders: null,
      ratePercent: null,
      expectedDeadlineBasis: PREPARATION_DEADLINE_BASIS,
      reason: 'Unavailable: the backend does not persist an immutable customer-communicated preparation-only expected Ready deadline or its communication history. The current pre-Ready ETA combines preparation and travel and is dynamically recalculated, so it cannot be treated as a historical preparation promise.',
    },
    lateHandover: {
      available: false,
      lateOrders: null,
      eligibleOrders: null,
      ratePercent: null,
      expectedDeadlineBasis: HANDOVER_DEADLINE_BASIS,
      reason: 'Unavailable: the backend does not persist an immutable customer-facing expected delivery or pickup deadline with its communication history. The current ETA is dynamically recalculated and is not an auditable handover promise.',
    },
  };
};
