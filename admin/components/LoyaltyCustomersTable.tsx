"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  getLoyaltyCustomers,
  type LoyaltyCustomerSort,
  type LoyaltyCustomersReport,
} from "@/lib/api";
import { useAdminOutlet } from "./AdminOutletProvider";

const PAGE_SIZE = 25;
const ALL_OUTLETS = "all";

const SORT_OPTIONS: Array<{ value: LoyaltyCustomerSort; label: string; description: string }> = [
  { value: "highest_orders", label: "Highest Orders", description: "Customers with the most qualifying orders first." },
  { value: "lowest_orders", label: "Lowest Orders", description: "Customers with the fewest qualifying orders first." },
  { value: "most_frequent", label: "Most Frequent", description: "Repeat customers with the shortest average gap between orders first." },
];

const money = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value || 0);

const count = (value: number) =>
  new Intl.NumberFormat("en-IN").format(value || 0);

const dateLabel = (value: string | null) => {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
};

export default function LoyaltyCustomersTable() {
  const {
    isOwner,
    isManager,
    outlets,
    selectedOutletId,
    outletId: assignedOutletId,
    loading: outletsLoading,
  } = useAdminOutlet();

  const [sort, setSort] = useState<LoyaltyCustomerSort>("highest_orders");
  const [outletFilter, setOutletFilter] = useState("");
  const [page, setPage] = useState(1);
  const [report, setReport] = useState<LoyaltyCustomersReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Keep the page's initial outlet aligned with the global Admin outlet selector.
  useEffect(() => {
    if (outletsLoading) return;
    if (isManager) {
      setOutletFilter(assignedOutletId ?? ALL_OUTLETS);
      return;
    }
    if (isOwner) {
      setOutletFilter(selectedOutletId ?? ALL_OUTLETS);
    }
  }, [outletsLoading, isManager, isOwner, assignedOutletId, selectedOutletId]);

  const activeSort = useMemo(
    () => SORT_OPTIONS.find((option) => option.value === sort) ?? SORT_OPTIONS[0],
    [sort],
  );

  const load = useCallback(async () => {
    if (outletsLoading || !outletFilter) {
      setLoading(true);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await getLoyaltyCustomers({
        sort,
        page,
        pageSize: PAGE_SIZE,
        outletId: outletFilter === ALL_OUTLETS ? null : outletFilter,
      });
      setReport(result);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load loyalty customers");
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [outletFilter, outletsLoading, page, sort]);

  useEffect(() => {
    void load();
  }, [load]);

  const changeSort = (nextSort: LoyaltyCustomerSort) => {
    setSort(nextSort);
    setPage(1);
  };

  const changeOutlet = (nextOutlet: string) => {
    setOutletFilter(nextOutlet);
    setPage(1);
  };

  const pagination = report?.pagination;
  const summary = report?.summary;

  return (
    <div className="space-y-6">
      <section className="grid gap-3 sm:grid-cols-3">
        <MetricCard label="Customers with orders" value={loading && !summary ? "—" : count(summary?.totalCustomers ?? 0)} />
        <MetricCard label="Qualifying orders" value={loading && !summary ? "—" : count(summary?.totalOrders ?? 0)} />
        <MetricCard label="Lifetime order value" value={loading && !summary ? "—" : money(summary?.lifetimeSpend ?? 0)} />
      </section>

      <section className="rounded-2xl border border-[#eadfe8] bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-zinc-900">Customer ranking</h2>
            <p className="mt-1 text-sm text-zinc-500">Sort customers using their qualifying Customer App order history.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="text-xs font-bold uppercase tracking-wide text-zinc-500" htmlFor="loyalty-outlet-filter">Outlet</label>
            <select
              id="loyalty-outlet-filter"
              value={outletFilter}
              onChange={(event) => changeOutlet(event.target.value)}
              disabled={isManager}
              className="min-w-[210px] rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-sm font-semibold text-zinc-800 outline-none focus:border-pink-500 focus:ring-2 focus:ring-pink-100 disabled:bg-zinc-100"
            >
              {isOwner ? <option value={ALL_OUTLETS}>All outlets</option> : null}
              {outlets.map((outlet) => (
                <option key={outlet._id} value={outlet._id}>{outlet.name}</option>
              ))}
              {isManager && assignedOutletId && !outlets.some((outlet) => outlet._id === assignedOutletId) ? (
                <option value={assignedOutletId}>Assigned outlet</option>
              ) : null}
            </select>
          </div>
        </div>

        <div className="mt-5 grid gap-2 sm:grid-cols-3" role="tablist" aria-label="Customer ranking filters">
          {SORT_OPTIONS.map((option) => {
            const active = sort === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => changeSort(option.value)}
                className={`rounded-xl border px-4 py-3 text-left transition ${active ? "border-[#cf1f68] bg-[#fff2f7] text-[#8f1649] shadow-sm" : "border-zinc-200 bg-white text-zinc-700 hover:border-pink-200 hover:bg-pink-50/40"}`}
              >
                <span className="block text-sm font-extrabold">{option.label}</span>
                <span className={`mt-1 block text-xs leading-5 ${active ? "text-[#9f4a70]" : "text-zinc-500"}`}>{option.description}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-zinc-500">{activeSort.description} “Most Frequent” uses the shortest average gap between repeat orders; customers with one order are placed after repeat customers.</p>
      </section>

      <section className="overflow-hidden rounded-2xl border border-[#eadfe8] bg-white shadow-sm">
        <div className="flex flex-col gap-2 border-b border-zinc-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-extrabold text-zinc-900">Loyalty customers</h2>
            <p className="mt-1 text-xs text-zinc-500">Full customer phone numbers · {PAGE_SIZE} customers per page</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-[#f8edf3] px-3 py-1.5 text-xs font-bold text-[#8f1649]">
              {pagination ? `${count(pagination.totalItems)} customers` : "— customers"}
            </span>
            <button type="button" onClick={() => void load()} disabled={loading} className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50">
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>

        {error ? (
          <div className="m-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{error}</div>
        ) : null}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left">
            <thead className="bg-[#fbf8fb] text-[11px] uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-5 py-3 font-extrabold">Rank</th>
                <th className="px-5 py-3 font-extrabold">Customer</th>
                <th className="px-5 py-3 font-extrabold">Phone number</th>
                <th className="px-5 py-3 text-right font-extrabold">Orders</th>
                <th className="px-5 py-3 text-right font-extrabold">Avg. gap</th>
                <th className="px-5 py-3 text-right font-extrabold">Last order</th>
                <th className="px-5 py-3 text-right font-extrabold">Lifetime value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {loading ? (
                <tr><td colSpan={7} className="px-5 py-12 text-center text-sm text-zinc-500">Loading customer ranking…</td></tr>
              ) : report?.items.length ? report.items.map((customer, index) => (
                <tr key={customer.id} className="hover:bg-[#fffafd]">
                  <td className="px-5 py-4 text-sm font-bold text-zinc-500">{((page - 1) * PAGE_SIZE) + index + 1}</td>
                  <td className="px-5 py-4">
                    <div className="text-sm font-bold text-zinc-900">{customer.name}</div>
                    <div className="mt-1 text-xs text-zinc-400">{count(customer.ordersLast90Days)} orders in last 90 days</div>
                  </td>
                  <td className="px-5 py-4">
                    {customer.phone ? (
                      <a href={`tel:${customer.phone}`} className="text-sm font-semibold text-[#a51855] underline decoration-[#e8b3ca] underline-offset-4 hover:text-[#74113d]">{customer.phone}</a>
                    ) : <span className="text-sm text-zinc-400">Not available</span>}
                  </td>
                  <td className="px-5 py-4 text-right text-sm font-extrabold tabular-nums text-zinc-900">{count(customer.totalOrders)}</td>
                  <td className="px-5 py-4 text-right text-sm tabular-nums text-zinc-700">{customer.averageGapDays === null ? "—" : `${customer.averageGapDays} days`}</td>
                  <td className="px-5 py-4 text-right text-sm text-zinc-600">{dateLabel(customer.lastOrderAt)}</td>
                  <td className="px-5 py-4 text-right text-sm font-bold tabular-nums text-zinc-900">{money(customer.lifetimeSpend)}</td>
                </tr>
              )) : (
                <tr><td colSpan={7} className="px-5 py-12 text-center text-sm text-zinc-500">No qualifying Customer App orders found for this outlet/filter.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-3 border-t border-zinc-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-medium text-zinc-500">
            {pagination && pagination.totalItems > 0
              ? `Showing ${count(((page - 1) * PAGE_SIZE) + 1)}–${count(Math.min(page * PAGE_SIZE, pagination.totalItems))} of ${count(pagination.totalItems)}`
              : "Showing 0 customers"}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={loading || !pagination?.hasPrevious}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40"
            >Previous</button>
            <span className="min-w-[92px] text-center text-xs font-bold text-zinc-600">Page {pagination?.page ?? page} / {pagination?.totalPages ?? 0}</span>
            <button
              type="button"
              onClick={() => setPage((current) => current + 1)}
              disabled={loading || !pagination?.hasNext}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40"
            >Next</button>
          </div>
        </div>
      </section>

      <p className="text-xs leading-5 text-zinc-500">
        Order counts use the backend&apos;s existing qualifying Customer App order rule: COD/non-UPI orders count, while UPI orders count only after successful payment. This page excludes counter and PwyAgent orders.
      </p>
    </div>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[#eadfe8] bg-white px-5 py-4 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-wide text-zinc-500">{label}</p>
      <p className="mt-2 text-2xl font-black tracking-tight text-zinc-900">{value}</p>
    </div>
  );
}
