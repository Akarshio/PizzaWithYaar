"use client";

import {
  useEffect,
  useState,
} from "react";

import {
  getSalesReport,
  type SalesPeriod,
  type SalesReport as SalesReportData,
} from "@/lib/api";

import { useAdminOutlet } from "./AdminOutletProvider";

const formatCurrency = (
  value: number
): string => {
  return `₹${value.toLocaleString(
    "en-IN"
  )}`;
};

const formatDate = (
  value: string
): string => {
  const date = new Date(
    `${value}T00:00:00`
  );

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return "—";
  }

  return date.toLocaleDateString(
    "en-IN",
    {
      day: "numeric",
      month: "short",
      year: "numeric",
    }
  );
};

export default function SalesReport() {
  const { outletId, loading: outletLoading } = useAdminOutlet();
  const [
    report,
    setReport,
  ] = useState<SalesReportData | null>(
    null
  );

  const [
    loading,
    setLoading,
  ] = useState(true);

  const [
    error,
    setError,
  ] = useState<string | null>(
    null
  );

  const [
    filter,
    setFilter,
  ] = useState<SalesPeriod>(
    "today"
  );

  const loadSales =
    async (): Promise<void> => {
      try {
        setLoading(true);
        setError(null);

        const data =
          await getSalesReport(
            filter,
            outletId
          );

        setReport(data);
      } catch (error) {
        console.error(
          "Sales report error:",
          error
        );

        setError(
          error instanceof Error
            ? error.message
            : "Failed to load sales"
        );
      } finally {
        setLoading(false);
      }
    };

  useEffect(() => {
    if (outletLoading) return;
    void loadSales();
  }, [filter, outletId, outletLoading]);

  if (outletLoading || loading) {
    return (
      <div className="rounded-2xl border border-zinc-400 bg-white p-8 text-center text-zinc-600">
        Loading sales...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-red-300 bg-red-100 p-6">
        <p className="font-semibold text-red-900">
          Failed to load sales
        </p>

        <p className="mt-1 text-sm text-red-900">
          {error}
        </p>

        <button
          type="button"
          onClick={() => {
            void loadSales();
          }}
          className="mt-4 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="rounded-2xl border border-zinc-400 bg-white p-8 text-center text-zinc-600">
        No sales data available.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* =====================================================
          FILTER
      ====================================================== */}

      <div className="flex flex-col gap-4 rounded-2xl border border-zinc-400 bg-white p-5 shadow-sm md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm font-semibold text-zinc-800">
            Sales Period
          </p>

          <p className="mt-1 text-sm text-zinc-600">
            Revenue is calculated from paid orders.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              ["today", "Today"],
              ["7days", "Last 7 Days"],
              ["30days", "Last 30 Days"],
              ["all", "All Time"],
            ] as [
              SalesPeriod,
              string
            ][]
          ).map(
            ([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setFilter(value);
                }}
                className={[
                  "rounded-xl px-4 py-2.5 text-sm font-semibold transition",
                  filter === value
                    ? "bg-pink-700 text-white"
                    : "border border-zinc-400 bg-white text-zinc-800 hover:bg-zinc-200",
                ].join(" ")}
              >
                {label}
              </button>
            )
          )}

          <button
            type="button"
            onClick={() => {
              void loadSales();
            }}
            className="rounded-xl border border-zinc-400 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800 hover:bg-zinc-200"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* =====================================================
          PRIMARY STATS
      ====================================================== */}

      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-zinc-400 bg-white p-6 shadow-sm">
          <p className="text-sm text-zinc-600">
            Revenue
          </p>

          <p className="mt-3 text-3xl font-bold text-zinc-950">
            {formatCurrency(
              report.revenue
            )}
          </p>

          <p className="mt-2 text-xs text-zinc-500">
            Paid orders only
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-400 bg-white p-6 shadow-sm">
          <p className="text-sm text-zinc-600">
            Total Orders
          </p>

          <p className="mt-3 text-3xl font-bold text-zinc-950">
            {report.totalOrders}
          </p>

          <p className="mt-2 text-xs text-zinc-500">
            Orders in selected period
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-400 bg-white p-6 shadow-sm">
          <p className="text-sm text-zinc-600">
            Paid Orders
          </p>

          <p className="mt-3 text-3xl font-bold text-zinc-950">
            {report.paidOrders}
          </p>

          <p className="mt-2 text-xs text-zinc-500">
            Successfully paid
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-400 bg-white p-6 shadow-sm">
          <p className="text-sm text-zinc-600">
            Average Order Value
          </p>

          <p className="mt-3 text-3xl font-bold text-zinc-950">
            {formatCurrency(
              Math.round(
                report.averageOrderValue
              )
            )}
          </p>

          <p className="mt-2 text-xs text-zinc-500">
            Average paid order
          </p>
        </div>
      </div>

      {/* =====================================================
          SECONDARY STATS
      ====================================================== */}

      <div className="grid gap-5 md:grid-cols-3">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <p className="text-sm font-medium text-amber-700">
            Pending Payments
          </p>

          <p className="mt-2 text-2xl font-bold text-amber-900">
            {
              report.pendingPayments
            }
          </p>
        </div>

        <div className="rounded-2xl border border-red-300 bg-red-100 p-5">
          <p className="text-sm font-medium text-red-900">
            Cancelled Orders
          </p>

          <p className="mt-2 text-2xl font-bold text-red-900">
            {
              report.cancelledOrders
            }
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
          <p className="text-sm font-medium text-emerald-700">
            Discount Given
          </p>

          <p className="mt-2 text-2xl font-bold text-emerald-900">
            {formatCurrency(
              report.discountGiven
            )}
          </p>
        </div>
      </div>

      {/* =====================================================
          DAILY SALES
      ====================================================== */}

      <div className="overflow-hidden rounded-2xl border border-zinc-400 bg-white shadow-sm">
        <div className="border-b border-zinc-400 px-6 py-5">
          <h2 className="text-lg font-bold text-zinc-950">
            Sales Breakdown
          </h2>

          <p className="mt-1 text-sm text-zinc-600">
            Paid sales grouped by day.
          </p>
        </div>

        {report.dailySales.length === 0 ? (
          <div className="p-10 text-center text-zinc-600">
            No paid sales found for this period.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left">
              <thead className="bg-zinc-200">
                <tr>
                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Date
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Sales
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-zinc-100">
                {report.dailySales.map(
                  (item) => (
                    <tr
                      key={item.date}
                      className="hover:bg-zinc-200"
                    >
                      <td className="px-6 py-5 text-sm font-medium text-zinc-900">
                        {formatDate(
                          item.date
                        )}
                      </td>

                      <td className="px-6 py-5 text-sm font-bold text-zinc-950">
                        {formatCurrency(
                          item.sales
                        )}
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}