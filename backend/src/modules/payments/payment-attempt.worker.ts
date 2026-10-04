import {
  listReconciliationCandidates,
  expirePaymentAttemptFinal,
} from "./payment-attempt.service.js";
import { PaymentAttempt } from "./payment-attempt.model.js";

let running = false;

export const reconcilePaymentAttempts = async () => {
  if (running) return;
  running = true;
  try {
    const candidates = await listReconciliationCandidates();
    for (const candidate of candidates) {
      try {
        // Always reconcile with Cashfree once more before allowing the server
        // expiry transition. A local deadline alone must never outrank a
        // provider-confirmed SUCCESS/FAILURE result.
        const { syncCashfreeCustomerPayment } = await import("./cashfree.service.js");
        const result = await syncCashfreeCustomerPayment(
          String(candidate.paymentId),
          String(candidate.customerId),
          { reconcileTerminal: true },
        );

        if (
          ["SUCCESS", "FAILED", "CANCELLED", "EXPIRED_FINAL", "STALE_SUCCESS"].includes(result.status)
        ) {
          continue;
        }

        const latest = await PaymentAttempt.findOne({ attemptId: candidate.attemptId }).lean();
        if (latest?.finalExpiryAt && latest.finalExpiryAt.getTime() <= Date.now() &&
            ["CREATED", "PROCESSING", "PENDING", "CANCEL_REQUESTED", "EXPIRED_SOFT"].includes(latest.status)) {
          await expirePaymentAttemptFinal(candidate.attemptId);
        }
      } catch (error) {
        console.error(
          "Payment attempt background reconciliation failed:",
          candidate.attemptId,
          error,
        );
      }
    }
  } finally {
    running = false;
  }
};

export const startPaymentAttemptReconciliationWorker = () => {
  const fallbackEnabled =
    String(process.env.PWY_UPI_RECONCILIATION_LOCAL_FALLBACK ?? "true").toLowerCase() === "true";

  // The protected HTTP endpoint is the production scheduler target. The
  // process-local timer remains as a backward-compatible best-effort fallback
  // until the external scheduler is configured; it is not the sole source of
  // payment correctness because webhooks and foreground reconciliation remain
  // authoritative as well.
  if (!fallbackEnabled) {
    console.log(
      "Payment reconciliation worker: external scheduler mode enabled; local interval fallback disabled.",
    );
    return () => undefined;
  }

  const intervalMs = Number(process.env.PWY_UPI_RECONCILIATION_INTERVAL_MS || 5 * 60_000);
  void reconcilePaymentAttempts();
  const timer = setInterval(() => void reconcilePaymentAttempts(), intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
};
