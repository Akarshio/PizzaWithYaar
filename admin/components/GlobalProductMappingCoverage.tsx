"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  confirmGlobalProductNotSold,
  getAdminMenu,
  getCustomerCoupons,
  getGlobalProductCoverageReport,
  remapGlobalProductKey,
  reopenGlobalProductCoverage,
  type CustomerCoupon,
  type GlobalProductCoverageEntry,
  type GlobalProductCoverageReport,
  type MenuItem,
} from "@/lib/api";
import { useAdminOutlet } from "./AdminOutletProvider";

type MappingAction = "remap" | "not_sold" | "reopen";

interface ActionTarget {
  mode: MappingAction;
  entry: GlobalProductCoverageEntry;
}

const targetKeysForCoupon = (coupon: CustomerCoupon): string[] =>
  [...new Set([
    ...(coupon.selectedProductKeys ?? []),
    ...(coupon.excludedProductKeys ?? []),
  ].map((key) => key.trim().toLowerCase()).filter(Boolean))].sort();

const statusPresentation = (status: GlobalProductCoverageEntry["status"]) => {
  if (status === "MAPPED") {
    return {
      label: "Mapped",
      className: "border-emerald-200 bg-emerald-50 text-emerald-800",
    };
  }
  if (status === "CONFIRMED_NOT_SOLD") {
    return {
      label: "Not Offered at This Outlet",
      className: "border-sky-200 bg-sky-50 text-sky-800",
    };
  }
  if (status === "AMBIGUOUS_MAPPING") {
    return {
      label: "Ambiguous",
      className: "border-amber-200 bg-amber-50 text-amber-900",
    };
  }
  return {
    label: "Unresolved",
    className: "border-rose-200 bg-rose-50 text-rose-800",
  };
};

const isReopenable = (status: GlobalProductCoverageEntry["status"]) =>
  status === "CONFIRMED_NOT_SOLD" || status === "MAPPING_CONFLICT";

const formatTargetRole = (coupon: CustomerCoupon, key: string): string => {
  const isIncluded = (coupon.selectedProductKeys ?? []).some(
    (value) => value.trim().toLowerCase() === key,
  );
  const isExcluded = (coupon.excludedProductKeys ?? []).some(
    (value) => value.trim().toLowerCase() === key,
  );
  if (isIncluded && isExcluded) return "Included + excluded target";
  if (isExcluded) return "Excluded product";
  return "Selected product";
};

export default function GlobalProductMappingCoverage() {
  const { isOwner } = useAdminOutlet();

  const [coupons, setCoupons] = useState<CustomerCoupon[]>([]);
  const [selectedCouponId, setSelectedCouponId] = useState("");
  const [report, setReport] = useState<GlobalProductCoverageReport | null>(null);
  const [loadingCoupons, setLoadingCoupons] = useState(true);
  const [loadingReport, setLoadingReport] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const [actionTarget, setActionTarget] = useState<ActionTarget | null>(null);
  const [actionMenuItems, setActionMenuItems] = useState<MenuItem[]>([]);
  const [menuItemsLoading, setMenuItemsLoading] = useState(false);
  const [menuItemsError, setMenuItemsError] = useState<string | null>(null);
  const [menuSearch, setMenuSearch] = useState("");
  const [selectedMenuItemId, setSelectedMenuItemId] = useState("");
  const [reason, setReason] = useState("");
  const [catalogChecked, setCatalogChecked] = useState(false);
  const [previousKeyNotSold, setPreviousKeyNotSold] = useState(false);
  const [savingAction, setSavingAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const selectedCoupon = useMemo(
    () => coupons.find((coupon) => coupon.id === selectedCouponId) ?? null,
    [coupons, selectedCouponId],
  );

  const loadReport = useCallback(async (couponId: string) => {
    if (!couponId) {
      setReport(null);
      return;
    }
    try {
      setLoadingReport(true);
      setPageError(null);
      setReport(null);
      const nextReport = await getGlobalProductCoverageReport(couponId);
      setReport(nextReport);
    } catch (error) {
      setReport(null);
      setPageError(error instanceof Error ? error.message : "Failed to load mapping coverage");
    } finally {
      setLoadingReport(false);
    }
  }, []);

  const loadCoupons = useCallback(async () => {
    try {
      setLoadingCoupons(true);
      setPageError(null);
      const allCoupons = await getCustomerCoupons();
      const eligible = allCoupons.filter(
        (coupon) => coupon.scope === "all_outlets" && targetKeysForCoupon(coupon).length > 0,
      );
      setCoupons(eligible);
      setSelectedCouponId((current) =>
        current && eligible.some((coupon) => coupon.id === current)
          ? current
          : eligible[0]?.id ?? "",
      );
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Failed to load All Outlets coupons");
    } finally {
      setLoadingCoupons(false);
    }
  }, []);

  useEffect(() => {
    if (isOwner) void loadCoupons();
  }, [isOwner, loadCoupons]);

  useEffect(() => {
    if (selectedCouponId) void loadReport(selectedCouponId);
    else setReport(null);
  }, [selectedCouponId, loadReport]);

  const refreshCurrentReport = async () => {
    await loadReport(selectedCouponId);
  };

  const openAction = async (mode: MappingAction, entry: GlobalProductCoverageEntry) => {
    setNotice(null);
    setActionError(null);
    setActionTarget({ mode, entry });
    setActionMenuItems([]);
    setMenuItemsError(null);
    setMenuSearch("");
    setSelectedMenuItemId("");
    setReason("");
    setCatalogChecked(false);
    setPreviousKeyNotSold(false);

    if (mode === "reopen" || !entry.outletId) return;

    try {
      setMenuItemsLoading(true);
      const items = await getAdminMenu(entry.outletId);
      setActionMenuItems(items);
      const candidateIds = new Set(entry.candidateMenuItemIds ?? []);
      const remappableCandidateIds = new Set(entry.remappableCandidateMenuItemIds ?? []);
      const suggested = items.find(
        (item) => candidateIds.has(item._id) && remappableCandidateIds.has(item._id) && Boolean(item.globalProductKey?.trim()),
      )?._id;
      if (suggested) setSelectedMenuItemId(suggested);
    } catch (error) {
      setMenuItemsError(error instanceof Error ? error.message : "Unable to inspect this outlet's menu catalog");
    } finally {
      setMenuItemsLoading(false);
    }
  };

  const closeAction = () => {
    if (savingAction) return;
    setActionTarget(null);
    setActionMenuItems([]);
    setMenuItemsError(null);
    setActionError(null);
  };

  const submitAction = async () => {
    if (!actionTarget) return;
    const { mode, entry } = actionTarget;
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 8 || trimmedReason.length > 500) {
      setActionError("Enter an audit reason between 8 and 500 characters.");
      return;
    }

    try {
      setSavingAction(true);
      setActionError(null);
      setNotice(null);

      if (mode === "remap") {
        if (!selectedMenuItemId) throw new Error("Select an existing mapped MenuItem to remap.");
        if (!previousKeyNotSold) throw new Error("Confirm that the previous global product key will no longer be sold at this outlet.");
        await remapGlobalProductKey({
          outletId: entry.outletId,
          menuItemId: selectedMenuItemId,
          newGlobalProductKey: entry.globalProductKey,
          confirmPreviousKeyNotSold: true,
          reason: trimmedReason,
        });
      } else if (mode === "not_sold") {
        if (!catalogChecked) {
          throw new Error(entry.status === "INACTIVE_MAPPING"
            ? "Confirm that this mapped MenuItem is intentionally Not Offered and must remain inactive."
            : "Confirm that you inspected the outlet catalog, including inactive MenuItems, and found no equivalent product.");
        }
        await confirmGlobalProductNotSold({
          outletId: entry.outletId,
          globalProductKey: entry.globalProductKey,
          reason: trimmedReason,
        });
      } else {
        await reopenGlobalProductCoverage({
          outletId: entry.outletId,
          globalProductKey: entry.globalProductKey,
          reason: trimmedReason,
        });
      }

      const successMessage = mode === "remap"
        ? `Mapping for ${entry.globalProductKey} at ${entry.outletName} was remapped. The backend audit record was retained.`
        : mode === "not_sold"
          ? entry.status === "INACTIVE_MAPPING"
            ? `${entry.globalProductKey} was confirmed Not Offered at ${entry.outletName}. Its MenuItem remains inactive; no product or availability fields were changed.`
            : `${entry.globalProductKey} was confirmed as Not Offered at ${entry.outletName}. The catalog and availability settings were not changed.`
          : `The Not Offered confirmation for ${entry.globalProductKey} at ${entry.outletName} was reopened. Audit history was retained.`;

      setActionTarget(null);
      setActionMenuItems([]);
      setNotice({ type: "success", message: successMessage });
      await loadReport(selectedCouponId);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "The mapping action failed. No success was reported.");
    } finally {
      setSavingAction(false);
    }
  };

  const reportCandidateMenuItems = useMemo(() => {
    const candidateIds = new Set(actionTarget?.entry.candidateMenuItemIds ?? []);
    return actionMenuItems.filter((item) => candidateIds.has(item._id));
  }, [actionMenuItems, actionTarget]);

  // The Not Offered confirmation intentionally reviews the entire outlet catalog.
  // This list is never used by the Remap dropdown.
  const visibleMenuItems = useMemo(() => {
    const query = menuSearch.trim().toLowerCase();
    if (!query) return actionMenuItems;
    return actionMenuItems.filter((item) =>
      `${item.name} ${item.category} ${item.globalProductKey ?? ""}`.toLowerCase().includes(query),
    );
  }, [actionMenuItems, menuSearch]);

  const remappableMenuItems = useMemo(() => {
    const remappableIds = new Set(actionTarget?.entry.remappableCandidateMenuItemIds ?? []);
    const query = menuSearch.trim().toLowerCase();
    return reportCandidateMenuItems.filter((item) => {
      if (!remappableIds.has(item._id) || !item.globalProductKey?.trim()) return false;
      if (!query) return true;
      return `${item.name} ${item.category} ${item.globalProductKey}`.toLowerCase().includes(query);
    });
  }, [actionTarget, reportCandidateMenuItems, menuSearch]);

  const candidatesWithoutRemappableKey = useMemo(() => {
    const remappableIds = new Set(actionTarget?.entry.remappableCandidateMenuItemIds ?? []);
    return reportCandidateMenuItems.filter(
      (item) => !remappableIds.has(item._id) || !item.globalProductKey?.trim(),
    );
  }, [actionTarget, reportCandidateMenuItems]);

  const counts = useMemo(() => {
    const entries = report?.entries ?? [];
    return {
      mapped: entries.filter((entry) => entry.status === "MAPPED").length,
      notOffered: entries.filter((entry) => entry.status === "CONFIRMED_NOT_SOLD").length,
      ambiguous: entries.filter((entry) => entry.status === "AMBIGUOUS_MAPPING").length,
      unresolved: entries.filter((entry) => !["MAPPED", "CONFIRMED_NOT_SOLD", "AMBIGUOUS_MAPPING"].includes(entry.status)).length,
    };
  }, [report]);

  if (!isOwner) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm font-semibold text-rose-800">
        Global Product Mapping Coverage is available to the owner only.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-3xl">
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-pink-700">Owner tools</p>
            <h2 className="mt-1 text-xl font-bold text-zinc-950">Global Product Mapping Coverage</h2>
            <p className="mt-2 text-sm leading-6 text-zinc-600">
              Review the persisted product keys used by All Outlets coupons across every active outlet. Mapping actions change catalog identity records only; they never change MenuItem availability, price, stock or menu state.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadCoupons()}
            disabled={loadingCoupons || loadingReport}
            className="rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-bold text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingCoupons ? "Refreshing..." : "Refresh coupons"}
          </button>
        </div>

        {notice ? (
          <div className={`mt-4 rounded-xl border px-4 py-3 text-sm font-medium ${notice.type === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`} role="status">
            {notice.message}
          </div>
        ) : null}
        {pageError ? (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{pageError}</div>
        ) : null}

        <div className="mt-5 grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <div>
            <label htmlFor="global-mapping-coupon" className="mb-2 block text-sm font-semibold text-zinc-800">All Outlets coupon</label>
            <select
              id="global-mapping-coupon"
              value={selectedCouponId}
              onChange={(event) => {
                setReport(null);
                setSelectedCouponId(event.target.value);
              }}
              disabled={loadingCoupons || coupons.length === 0}
              className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm text-zinc-900 outline-none focus:border-pink-500 focus:ring-2 focus:ring-pink-100 disabled:bg-zinc-100"
            >
              {coupons.length === 0 ? <option value="">No product-targeted All Outlets coupons</option> : null}
              {coupons.map((coupon) => (
                <option key={coupon.id} value={coupon.id}>{coupon.code} — {coupon.name}{coupon.active ? "" : " (Inactive)"}</option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => void refreshCurrentReport()}
            disabled={!selectedCouponId || loadingReport}
            className="rounded-xl bg-[#cf1f68] px-4 py-3 text-sm font-bold text-white hover:bg-[#b91b5d] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingReport ? "Loading coverage..." : "Refresh coverage"}
          </button>
        </div>

        {selectedCoupon ? (
          <div className="mt-3 flex flex-wrap gap-2 text-xs text-zinc-600">
            <span className="rounded-lg bg-zinc-100 px-2.5 py-1">{targetKeysForCoupon(selectedCoupon).length} targeted keys</span>
            <span className="rounded-lg bg-zinc-100 px-2.5 py-1">{selectedCoupon.active ? "Coupon active" : "Coupon inactive"}</span>
            <span className="rounded-lg bg-zinc-100 px-2.5 py-1">{report?.checkedOutletCount ?? "—"} active outlets checked</span>
          </div>
        ) : null}
      </section>

      {report && selectedCoupon ? (
        <>
          <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[
              { label: "Mapped", value: counts.mapped, style: "border-emerald-200 bg-emerald-50 text-emerald-800" },
              { label: "Unresolved", value: counts.unresolved, style: "border-rose-200 bg-rose-50 text-rose-800" },
              { label: "Ambiguous", value: counts.ambiguous, style: "border-amber-200 bg-amber-50 text-amber-900" },
              { label: "Not Offered", value: counts.notOffered, style: "border-sky-200 bg-sky-50 text-sky-800" },
            ].map((item) => (
              <div key={item.label} className={`rounded-2xl border p-4 ${item.style}`}>
                <p className="text-xs font-bold uppercase tracking-wide">{item.label}</p>
                <p className="mt-1 text-2xl font-black tabular-nums">{item.value}</p>
              </div>
            ))}
          </section>

          <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
            <div className="border-b border-zinc-200 px-5 py-4">
              <h3 className="font-bold text-zinc-950">Outlet coverage details</h3>
              <p className="mt-1 text-xs text-zinc-500">The report includes active outlets and is generated from backend MenuItem and coverage records.</p>
            </div>
            {loadingReport ? (
              <p className="p-6 text-sm text-zinc-500">Loading outlet coverage...</p>
            ) : report.entries.length === 0 ? (
              <p className="p-6 text-sm text-zinc-500">This coupon has no saved selected or excluded global product keys.</p>
            ) : (
              <div className="divide-y divide-zinc-100">
                {report.entries.map((entry, index) => {
                  const presentation = statusPresentation(entry.status);
                  const canRemap = entry.outletId && entry.status === "KEY_MISMATCH" && (entry.remappableCandidateMenuItemIds?.length ?? 0) > 0;
                  const hasUnassignedCandidate = (entry.candidateMenuItemIds?.length ?? 0) > (entry.remappableCandidateMenuItemIds?.length ?? 0);
                  const canConfirmNotSold = entry.outletId && entry.status === "MISSING_MAPPING";
                  const canConfirmInactiveNotSold = entry.outletId && entry.status === "INACTIVE_MAPPING";
                  const canReopen = entry.outletId && isReopenable(entry.status);
                  return (
                    <article key={`${entry.outletId || "global"}:${entry.globalProductKey}:${index}`} className="p-5">
                      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`rounded-full border px-2.5 py-1 text-[11px] font-extrabold ${presentation.className}`}>{presentation.label}</span>
                            <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-semibold text-zinc-600">{formatTargetRole(selectedCoupon!, entry.globalProductKey)}</span>
                          </div>
                          <h4 className="mt-2 text-base font-bold text-zinc-950">{entry.globalProductKey}</h4>
                          <p className="mt-1 text-sm font-semibold text-zinc-700">{entry.outletName}</p>
                          {entry.menuItemNames?.length ? (
                            <div className="mt-2 flex flex-wrap gap-2">
                              {entry.menuItemNames.map((name, itemIndex) => (
                                <span key={`${name}:${itemIndex}`} className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs text-zinc-700">
                                  {name}{entry.currentKeys?.[itemIndex] ? ` · ${entry.currentKeys[itemIndex]}` : " · no key"}
                                </span>
                              ))}
                            </div>
                          ) : null}
                          <p className="mt-3 max-w-4xl text-sm leading-6 text-zinc-600">{entry.manualResolution}</p>
                          {entry.status === "INACTIVE_MAPPING" ? (
                            <p className="mt-2 text-xs font-semibold text-amber-800">This MenuItem is inactive. Inactive does not mean Not Offered; availability must remain managed through the existing Menu controls.</p>
                          ) : null}
                          {entry.status === "AMBIGUOUS_MAPPING" ? (
                            <p className="mt-2 text-xs font-semibold text-amber-800">Resolve the duplicate/candidate MenuItems first. Not Offered confirmation is intentionally unavailable while mapping is ambiguous.</p>
                          ) : null}
                          {entry.status === "MISSING_MAPPING" ? (
                            <p className="mt-2 text-xs text-zinc-500">For an existing MenuItem with no key, assign its initial key through <Link href="/admin/menu" className="font-bold text-pink-700 underline">Menu management</Link>. Remap is only for a coverage-report candidate that already has a key.</p>
                          ) : null}
                          {hasUnassignedCandidate ? (
                            <p className="mt-2 text-xs font-semibold text-amber-800">One or more identified candidates do not have an eligible existing globalProductKey. For any candidate with a blank key, assign its initial key through the existing <Link href="/admin/menu" className="font-bold text-pink-700 underline">Menu editor</Link>. Remap is not offered for candidates without a valid, different assigned key.</p>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2">
                          {canRemap ? (
                            <button type="button" onClick={() => void openAction("remap", entry)} className="rounded-xl border border-indigo-200 px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-50">Remap</button>
                          ) : null}
                          {canConfirmNotSold ? (
                            <button type="button" onClick={() => void openAction("not_sold", entry)} className="rounded-xl border border-sky-200 px-3 py-2 text-xs font-bold text-sky-800 hover:bg-sky-50">Not Offered at This Outlet</button>
                          ) : null}
                          {canConfirmInactiveNotSold ? (
                            <button type="button" onClick={() => void openAction("not_sold", entry)} className="rounded-xl border border-sky-200 px-3 py-2 text-xs font-bold text-sky-800 hover:bg-sky-50">Confirm Not Offered (Keep Inactive)</button>
                          ) : null}
                          {canReopen ? (
                            <button type="button" onClick={() => void openAction("reopen", entry)} className="rounded-xl border border-amber-200 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-50">Reopen</button>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : null}

      {!loadingCoupons && coupons.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-8 text-center">
          <h3 className="font-bold text-zinc-900">No product-targeted All Outlets coupons</h3>
          <p className="mt-2 text-sm text-zinc-500">Only explicit All Outlets coupons with selected or excluded global product keys appear here. Legacy and Specific Outlet coupons are not changed.</p>
        </div>
      ) : null}

      {actionTarget ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="mapping-action-title">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-start justify-between border-b border-zinc-200 bg-white px-5 py-4">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wide text-pink-700">Owner-only catalog mapping action</p>
                <h3 id="mapping-action-title" className="mt-1 text-lg font-bold text-zinc-950">
                  {actionTarget.mode === "remap" ? "Remap existing MenuItem" : actionTarget.mode === "not_sold" ? actionTarget.entry.status === "INACTIVE_MAPPING" ? "Confirm Not Offered (Keep Inactive)" : "Confirm Not Offered at This Outlet" : "Reopen mapping confirmation"}
                </h3>
                <p className="mt-1 text-sm text-zinc-600">{actionTarget.entry.globalProductKey} · {actionTarget.entry.outletName}</p>
              </div>
              <button type="button" onClick={closeAction} disabled={savingAction} className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-semibold text-zinc-700 disabled:opacity-50">Close</button>
            </div>

            <div className="space-y-4 p-5">
              {actionTarget.mode === "remap" ? (
                <>
                  <div className="rounded-xl border border-indigo-100 bg-indigo-50 p-3 text-sm leading-6 text-indigo-900">
                    Select the existing MenuItem that you have verified is equivalent to this global product. The backend changes only its <code>globalProductKey</code>, records the mapping audit, and records the previous key as no longer offered at this outlet. This does not change availability, price, stock or menu state.
                  </div>
                  {menuItemsLoading ? <p className="text-sm text-zinc-500">Loading this outlet's menu catalog...</p> : null}
                  {menuItemsError ? <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{menuItemsError}</p> : null}
                  {!menuItemsLoading && !menuItemsError ? (
                    <>
                      <input value={menuSearch} onChange={(event) => setMenuSearch(event.target.value)} placeholder="Search coverage-report candidates only" className="w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-sm" />
                      <label htmlFor="remap-menu-item" className="block text-sm font-semibold text-zinc-800">Coverage-report candidate MenuItems with an assigned key</label>
                      <select id="remap-menu-item" value={selectedMenuItemId} onChange={(event) => setSelectedMenuItemId(event.target.value)} className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-3 text-sm">
                        <option value="">Select an identified candidate</option>
                        {remappableMenuItems.map((item) => (
                          <option key={item._id} value={item._id}>{item.name} · {item.category} · {item.globalProductKey}{item.active ? "" : " · inactive"}</option>
                        ))}
                      </select>
                      {candidatesWithoutRemappableKey.length > 0 ? (
                        <p className="text-xs text-amber-800">
                          {candidatesWithoutRemappableKey.map((item) => item.name).join(", ")} {candidatesWithoutRemappableKey.length === 1 ? "is an identified candidate without an eligible existing globalProductKey. If its key is blank, assign its initial key through the existing" : "are identified candidates without an eligible existing globalProductKey. If their keys are blank, assign their initial keys through the existing"} <Link href="/admin/menu" className="font-bold underline">Menu editor</Link>. These candidates are not available for Remap.
                        </p>
                      ) : null}
                      {reportCandidateMenuItems.length === 0 ? (
                        <p className="text-xs text-amber-800">The coverage report identified no candidate MenuItems for this key. Do not select an unrelated item. Verify the equivalent product and assign its initial key through the existing <Link href="/admin/menu" className="font-bold underline">Menu editor</Link>.</p>
                      ) : null}
                      {reportCandidateMenuItems.length > 0 && remappableMenuItems.length === 0 && candidatesWithoutRemappableKey.length === 0 ? (
                        <p className="text-xs text-amber-800">No identified candidate matches this search.</p>
                      ) : null}
                    </>
                  ) : null}
                  <label className="flex items-start gap-3 rounded-xl border border-zinc-200 p-3 text-sm text-zinc-700">
                    <input type="checkbox" checked={previousKeyNotSold} onChange={(event) => setPreviousKeyNotSold(event.target.checked)} className="mt-0.5 h-4 w-4 accent-pink-600" />
                    <span>I explicitly confirm that the selected MenuItem's previous global product identity will no longer be sold at this outlet.</span>
                  </label>
                </>
              ) : null}

              {actionTarget.mode === "not_sold" ? (
                <>
                  <div className="rounded-xl border border-sky-100 bg-sky-50 p-3 text-sm leading-6 text-sky-900">
                    {actionTarget.entry.status === "INACTIVE_MAPPING" ? (
                      <>
                        Confirm only if the mapped MenuItem ({actionTarget.entry.menuItemNames?.join(", ") || actionTarget.entry.menuItemIds?.join(", ")}) is intentionally not offered at this outlet. The MenuItem must remain <strong>inactive</strong>. This action only records an Owner confirmation and audit history; it does not modify active status, availability, stock, price, variants or any product data. The inactive item remains unavailable to customers and cannot receive a coupon discount at this outlet.
                      </>
                    ) : (
                      <>Use this only when no equivalent MenuItem exists in this outlet's catalog. This is a product catalog mapping declaration, not an availability toggle. It will not activate/deactivate any MenuItem or change price, stock or menu state.</>
                    )}
                  </div>
                  {menuItemsLoading ? <p className="text-sm text-zinc-500">Loading the complete outlet catalog for your review...</p> : null}
                  {menuItemsError ? <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{menuItemsError}</p> : null}
                  {!menuItemsLoading && !menuItemsError ? (
                    <div className="rounded-xl border border-zinc-200">
                      <div className="border-b border-zinc-200 p-3">
                        <p className="text-sm font-bold text-zinc-800">Outlet catalog · {actionMenuItems.length} MenuItems</p>
                        <input value={menuSearch} onChange={(event) => setMenuSearch(event.target.value)} placeholder="Search catalog before confirming" className="mt-2 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
                      </div>
                      <div className="max-h-48 divide-y divide-zinc-100 overflow-y-auto">
                        {visibleMenuItems.map((item) => (
                          <div key={item._id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                            <div className="min-w-0"><p className="truncate font-semibold text-zinc-800">{item.name}</p><p className="text-xs text-zinc-500">{item.category}</p></div>
                            <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${item.active ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-600"}`}>{item.active ? "Active" : "Inactive"}</span>
                          </div>
                        ))}
                        {visibleMenuItems.length === 0 ? <p className="p-3 text-sm text-zinc-500">No catalog items match this search.</p> : null}
                      </div>
                    </div>
                  ) : null}
                  <label className="flex items-start gap-3 rounded-xl border border-sky-200 p-3 text-sm text-zinc-700">
                    <input type="checkbox" checked={catalogChecked} onChange={(event) => setCatalogChecked(event.target.checked)} disabled={menuItemsLoading || Boolean(menuItemsError)} className="mt-0.5 h-4 w-4 accent-pink-600" />
                    <span>{actionTarget.entry.status === "INACTIVE_MAPPING"
                      ? `I confirm that ${actionTarget.entry.menuItemNames?.join(", ") || "the mapped MenuItem"} is intentionally Not Offered at this outlet and must remain inactive. I understand this action does not change its product or availability data.`
                      : "I inspected this outlet's catalog, including inactive MenuItems, and confirm that no equivalent MenuItem exists here. An inactive item is not automatically considered Not Offered."}</span>
                  </label>
                </>
              ) : null}

              {actionTarget.mode === "reopen" ? (
                <div className="rounded-xl border border-amber-100 bg-amber-50 p-3 text-sm leading-6 text-amber-900">
                  Reopen this previous Not Offered confirmation so the outlet/product mapping can be reviewed again. The existing audit history remains preserved.
                </div>
              ) : null}

              {actionError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800" role="alert">
                  {actionError}
                </div>
              ) : null}

              <div>
                <label htmlFor="mapping-action-reason" className="mb-2 block text-sm font-semibold text-zinc-800">Audit reason (8–500 characters)</label>
                <textarea id="mapping-action-reason" value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={500} placeholder="Explain the catalog verification performed and why this mapping action is required..." className="w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-sm outline-none focus:border-pink-500 focus:ring-2 focus:ring-pink-100" />
                <p className="mt-1 text-right text-xs text-zinc-500">{reason.trim().length}/500</p>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-zinc-100 pt-4 sm:flex-row sm:justify-end">
                <button type="button" onClick={closeAction} disabled={savingAction} className="rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-bold text-zinc-700 disabled:opacity-50">Cancel</button>
                <button
                  type="button"
                  onClick={() => void submitAction()}
                  disabled={savingAction || reason.trim().length < 8 || reason.trim().length > 500 || (actionTarget.mode === "remap" && (!selectedMenuItemId || !previousKeyNotSold || menuItemsLoading || Boolean(menuItemsError))) || (actionTarget.mode === "not_sold" && (!catalogChecked || menuItemsLoading || Boolean(menuItemsError)))}
                  className="rounded-xl bg-[#cf1f68] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#b91b5d] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingAction ? "Saving audit action..." : actionTarget.mode === "remap" ? "Confirm Remap" : actionTarget.mode === "not_sold" ? actionTarget.entry.status === "INACTIVE_MAPPING" ? "Confirm Not Offered (Keep Inactive)" : "Confirm Not Offered at This Outlet" : "Reopen Mapping"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
