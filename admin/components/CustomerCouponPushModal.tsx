"use client";

import { useMemo, useState } from "react";

import {
  sendCustomerCouponPush,
  type CustomerCoupon,
  type CustomerCouponPushAudience,
  type CustomerCouponPushSegment,
} from "@/lib/api";

import { useAdminOutlet } from "./AdminOutletProvider";

interface Props {
  coupon: CustomerCoupon;
  onClose: () => void;
  onSent: (message: string) => void;
}

const audienceLabels: Record<CustomerCouponPushAudience, string> = {
  all: "All customers",
  new_users: "New users (last 7 days)",
  inactive_30d: "Inactive customers (no order in 30 days)",
  specific_outlet: "Specific outlet customers",
  segment: "Specific customer segment",
};

const segmentLabels: Record<CustomerCouponPushSegment, string> = {
  never_ordered: "Never ordered",
  frequent: "Frequent customers (3+ orders)",
  high_value: "High-value customers (₹1,000+ lifetime spend)",
};

export default function CustomerCouponPushModal({
  coupon,
  onClose,
  onSent,
}: Props) {
  const {
    outlets,
    selectedOutletId,
  } = useAdminOutlet();

  const defaultOutletId = useMemo(
    () => coupon.outletId ?? selectedOutletId ?? outlets[0]?._id ?? "",
    [coupon.outletId, selectedOutletId, outlets],
  );

  const [audience, setAudience] =
    useState<CustomerCouponPushAudience>("all");
  const [outletId, setOutletId] =
    useState(defaultOutletId);
  const [segment, setSegment] =
    useState<CustomerCouponPushSegment>("never_ordered");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSend = async () => {
    setError(null);

    if (
      audience === "specific_outlet" &&
      !outletId
    ) {
      setError("Select an outlet before sending.");
      return;
    }

    try {
      setSending(true);

      const result = await sendCustomerCouponPush(coupon.id, {
        audience,
        ...(audience === "specific_outlet" ? { outletId } : {}),
        ...(audience === "segment" ? { segment } : {}),
      });

      onSent(
        `Push sent to ${result.sent} device${result.sent === 1 ? "" : "s"}; ${result.failed} failed. Targeted ${result.targeted} device${result.targeted === 1 ? "" : "s"}.`,
      );
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "Failed to send customer coupon push",
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
        <div className="border-b border-zinc-200 px-6 py-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-pink-600">
            Customer Coupon Push
          </p>
          <h2 className="mt-1 text-xl font-bold text-zinc-900">
            Send {coupon.code}
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            Only registered customers with notification access will receive this push.
          </p>
        </div>

        <div className="space-y-5 p-6">
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
            <p className="text-sm font-semibold text-zinc-900">
              {coupon.pushNotificationTitle?.trim() || `${coupon.name} 🎉`}
            </p>
            <p className="mt-1 text-sm text-zinc-600">
              {coupon.pushNotificationBody?.trim() || `Use code ${coupon.code} on your next order.`}
            </p>
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold text-zinc-700">
              Target audience
            </label>
            <div className="space-y-2">
              {(
                Object.keys(audienceLabels) as CustomerCouponPushAudience[]
              ).map((value) => (
                <label
                  key={value}
                  className="flex cursor-pointer items-center gap-3 rounded-xl border border-zinc-200 px-4 py-3 hover:bg-zinc-50"
                >
                  <input
                    type="radio"
                    name="coupon-push-audience"
                    value={value}
                    checked={audience === value}
                    onChange={() => setAudience(value)}
                    disabled={sending}
                    className="h-4 w-4 accent-pink-600"
                  />
                  <span className="text-sm font-medium text-zinc-700">
                    {audienceLabels[value]}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {audience === "specific_outlet" ? (
            <div>
              <label
                htmlFor="coupon-push-outlet"
                className="mb-2 block text-sm font-semibold text-zinc-700"
              >
                Outlet
              </label>
              <select
                id="coupon-push-outlet"
                value={outletId}
                onChange={(event) => setOutletId(event.target.value)}
                disabled={sending}
                className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
              >
                <option value="">Select outlet</option>
                {outlets
                  .filter((outlet) => outlet.active)
                  .map((outlet) => (
                    <option key={outlet._id} value={outlet._id}>
                      {outlet.code} — {outlet.name}
                    </option>
                  ))}
              </select>
            </div>
          ) : null}

          {audience === "segment" ? (
            <div>
              <label
                htmlFor="coupon-push-segment"
                className="mb-2 block text-sm font-semibold text-zinc-700"
              >
                Segment
              </label>
              <select
                id="coupon-push-segment"
                value={segment}
                onChange={(event) =>
                  setSegment(event.target.value as CustomerCouponPushSegment)
                }
                disabled={sending}
                className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
              >
                {(
                  Object.keys(segmentLabels) as CustomerCouponPushSegment[]
                ).map((value) => (
                  <option key={value} value={value}>
                    {segmentLabels[value]}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          ) : null}

          <div className="flex justify-end gap-3 border-t border-zinc-200 pt-5">
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              className="rounded-xl border border-zinc-300 px-5 py-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={sending}
              className="rounded-xl bg-pink-600 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sending ? "Sending..." : "Send Push"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
