"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  createCustomerCoupon,
  deleteCustomerCoupon,
  getCustomerCoupons,
  toggleCustomerCoupon,
  updateCustomerCoupon,
  type CustomerCoupon,
  type CreateCustomerCouponInput,
} from "@/lib/api";
import { useAdminOutlet } from "./AdminOutletProvider";

const formatDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
};

const toDateTimeLocal = (value?: string): string => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset();
  const local = new Date(date.getTime() - offset * 60_000);
  return local.toISOString().slice(0, 16);
};

const toIso = (value: string): string => new Date(value).toISOString();

function CustomerCouponForm({
  coupon,
  onSaved,
  onCancel,
}: {
  coupon: CustomerCoupon | null;
  onSaved: (value: CustomerCoupon) => void;
  onCancel: () => void;
}) {
  const { outlets, outletId, isOwner } = useAdminOutlet();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<"new_user" | "normal">("normal");
  const [discountType, setDiscountType] = useState<"flat" | "percentage">("flat");
  const [discountValue, setDiscountValue] = useState("");
  const [minOrderValue, setMinOrderValue] = useState("0");
  const [maxDiscount, setMaxDiscount] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [totalUsageLimit, setTotalUsageLimit] = useState("");
  const [perCustomerLimit, setPerCustomerLimit] = useState("1");
  const [couponOutletId, setCouponOutletId] = useState("");
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!coupon) {
      setCode("");
      setName("");
      setType("normal");
      setDiscountType("flat");
      setDiscountValue("");
      setMinOrderValue("0");
      setMaxDiscount("");
      setStartAt("");
      setEndAt("");
      setTotalUsageLimit("");
      setPerCustomerLimit("1");
      setCouponOutletId(outletId ?? "");
      setActive(true);
      setError(null);
      return;
    }

    setCode(coupon.code);
    setName(coupon.name);
    setType(coupon.type);
    setDiscountType(coupon.discountType);
    setDiscountValue(String(coupon.discountValue));
    setMinOrderValue(String(coupon.minOrderValue));
    setMaxDiscount(coupon.maxDiscount == null ? "" : String(coupon.maxDiscount));
    setStartAt(toDateTimeLocal(coupon.startAt));
    setEndAt(toDateTimeLocal(coupon.endAt));
    setTotalUsageLimit(coupon.totalUsageLimit == null ? "" : String(coupon.totalUsageLimit));
    setPerCustomerLimit(String(coupon.perCustomerLimit));
    setCouponOutletId(coupon.outletId ?? "");
    setActive(coupon.active);
    setError(null);
  }, [coupon, outletId]);

  useEffect(() => {
    if (type === "new_user") setPerCustomerLimit("1");
  }, [type]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!code.trim() || !name.trim()) {
      setError("Coupon code and name are required.");
      return;
    }
    if (!startAt || !endAt) {
      setError("Start and end date/time are required.");
      return;
    }
    const start = new Date(startAt);
    const end = new Date(endAt);
    const discount = Number(discountValue);
    const minimum = Number(minOrderValue);
    const max = maxDiscount.trim() ? Number(maxDiscount) : null;
    const usageLimit = totalUsageLimit.trim() ? Number(totalUsageLimit) : null;
    const customerLimit = Number(perCustomerLimit);

    if (!Number.isFinite(discount) || discount <= 0) {
      setError("Discount value must be greater than 0.");
      return;
    }
    if (discountType === "percentage" && discount > 100) {
      setError("Percentage discount cannot exceed 100%.");
      return;
    }
    if (!Number.isFinite(minimum) || minimum < 0) {
      setError("Minimum order value cannot be negative.");
      return;
    }
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      setError("End date/time must be after the start date/time.");
      return;
    }
    if (type === "new_user" && customerLimit !== 1) {
      setError("New-user coupons can only be used once per customer.");
      return;
    }
    if (max !== null && (!Number.isFinite(max) || max < 0)) {
      setError("Max discount is invalid.");
      return;
    }
    if (usageLimit !== null && (!Number.isFinite(usageLimit) || usageLimit < 1)) {
      setError("Total usage limit must be at least 1.");
      return;
    }
    if (!isOwner && !outletId) {
      setError("No outlet is assigned to this admin.");
      return;
    }

    const payload: CreateCustomerCouponInput = {
      code: code.trim().toUpperCase(),
      name: name.trim(),
      type,
      outletId: (isOwner ? couponOutletId : outletId) || null,
      discountType,
      discountValue: discount,
      minOrderValue: minimum,
      maxDiscount: max,
      startAt: toIso(startAt),
      endAt: toIso(endAt),
      totalUsageLimit: usageLimit,
      perCustomerLimit: type === "new_user" ? 1 : customerLimit,
      active,
      restoresOnCancellation: false,
    };

    try {
      setSaving(true);
      const saved = coupon
        ? await updateCustomerCoupon(coupon.id, payload)
        : await createCustomerCoupon(payload);
      onSaved(saved);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Failed to save customer coupon");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-5">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-pink-600">Customer Coupon Management</p>
            <h2 className="mt-1 text-xl font-black text-slate-950">{coupon ? "Edit Customer Coupon" : "Create Customer Coupon"}</h2>
            <p className="mt-1 text-xs text-slate-500">Customer-only coupon. It does not use the PwyAgent offer collection.</p>
          </div>
          <button type="button" onClick={onCancel} disabled={saving} className="h-10 w-10 rounded-xl border border-slate-200 text-lg text-slate-500 hover:bg-slate-50">×</button>
        </div>

        <form onSubmit={submit} className="min-h-0 overflow-y-auto px-6 py-6">
          {error ? <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</div> : null}

          <div className="grid gap-5 md:grid-cols-2">
            <label className="block md:col-span-2"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-500">Coupon code</span><input value={code} onChange={(e) => setCode(e.target.value)} disabled={saving || Boolean(coupon)} placeholder="WELCOME50" className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-900 outline-none focus:border-pink-500" /></label>
            <label className="block md:col-span-2"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-500">Name</span><input value={name} onChange={(e) => setName(e.target.value)} disabled={saving} placeholder="Welcome ₹50 Off" className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-900 outline-none focus:border-pink-500" /></label>
            <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-500">Coupon type</span><select value={type} onChange={(e) => setType(e.target.value as "new_user" | "normal")} disabled={saving} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900"><option value="new_user">New user</option><option value="normal">Common</option></select></label>
            <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-500">Outlet</span><select value={couponOutletId} onChange={(e) => setCouponOutletId(e.target.value)} disabled={saving || !isOwner} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900"><option value="">All outlets</option>{outlets.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>
            <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-500">Discount type</span><select value={discountType} onChange={(e) => setDiscountType(e.target.value as "flat" | "percentage")} disabled={saving} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900"><option value="flat">Flat amount</option><option value="percentage">Percentage</option></select></label>
            <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-500">Discount value</span><input type="number" min="0" step="0.01" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} disabled={saving} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900" /></label>
            <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-500">Minimum order</span><input type="number" min="0" step="0.01" value={minOrderValue} onChange={(e) => setMinOrderValue(e.target.value)} disabled={saving} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900" /></label>
            <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-500">Max discount</span><input type="number" min="0" step="0.01" value={maxDiscount} onChange={(e) => setMaxDiscount(e.target.value)} disabled={saving} placeholder="Optional" className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900" /></label>
            <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-500">Start</span><input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} disabled={saving} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900" /></label>
            <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-500">End</span><input type="datetime-local" value={endAt} onChange={(e) => setEndAt(e.target.value)} disabled={saving} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900" /></label>
            <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-500">Total usage limit</span><input type="number" min="1" step="1" value={totalUsageLimit} onChange={(e) => setTotalUsageLimit(e.target.value)} disabled={saving} placeholder="Unlimited" className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900" /></label>
            <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-500">Per-customer limit</span><input type="number" min="1" step="1" value={perCustomerLimit} onChange={(e) => setPerCustomerLimit(e.target.value)} disabled={saving || type === "new_user"} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900" /></label>
          </div>

          <div className="mt-6 flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
            <div><p className="text-sm font-black text-slate-950">Active coupon</p><p className="mt-1 text-xs text-slate-500">Only active, currently valid coupons appear in the customer app.</p></div>
            <button type="button" onClick={() => setActive((value) => !value)} disabled={saving} className={`rounded-full px-4 py-2 text-xs font-extrabold ${active ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>{active ? "Active" : "Inactive"}</button>
          </div>

          <div className="mt-7 flex justify-end gap-3"><button type="button" onClick={onCancel} disabled={saving} className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50">Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-slate-950 px-5 py-3 text-sm font-extrabold text-white hover:bg-slate-800 disabled:opacity-50">{saving ? "Saving..." : coupon ? "Update Coupon" : "Create Coupon"}</button></div>
        </form>
      </div>
    </div>
  );
}

export default function CustomerCouponTable() {
  const { loading: outletLoading } = useAdminOutlet();
  const [coupons, setCoupons] = useState<CustomerCoupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "new_user" | "normal">("all");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<CustomerCoupon | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async () => {
    try {
      setLoading(true);
      setError(null);
      setCoupons(await getCustomerCoupons());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load customer coupons");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (!outletLoading) void load(); }, [outletLoading]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return coupons.filter((coupon) => {
      const matchesType = typeFilter === "all" || coupon.type === typeFilter;
      const matchesQuery = !query || coupon.code.toLowerCase().includes(query) || coupon.name.toLowerCase().includes(query);
      return matchesType && matchesQuery;
    });
  }, [coupons, search, typeFilter]);

  const handleSaved = (saved: CustomerCoupon) => {
    setCoupons((current) => {
      const exists = current.some((item) => item.id === saved.id);
      return exists ? current.map((item) => item.id === saved.id ? saved : item) : [saved, ...current];
    });
    setShowForm(false);
    setEditing(null);
  };

  const toggle = async (coupon: CustomerCoupon) => {
    try {
      setBusyId(coupon.id);
      const updated = await toggleCustomerCoupon(coupon.id, !coupon.active);
      setCoupons((current) => current.map((item) => item.id === updated.id ? updated : item));
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : "Failed to update coupon status");
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (coupon: CustomerCoupon) => {
    if (!window.confirm(`Delete customer coupon \"${coupon.code}\" permanently?`)) return;
    try {
      setBusyId(coupon.id);
      await deleteCustomerCoupon(coupon.id);
      setCoupons((current) => current.filter((item) => item.id !== coupon.id));
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Failed to delete coupon");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div><p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-pink-600">Customer-only</p><h2 className="mt-1 text-lg font-black text-slate-950">Coupons</h2><p className="mt-1 text-xs text-slate-500">Manage new-user and common customer coupons. PwyAgent offers stay separate.</p></div>
          <button type="button" onClick={() => { setEditing(null); setShowForm(true); setError(null); }} className="rounded-xl bg-slate-950 px-5 py-3 text-sm font-extrabold text-white hover:bg-slate-800">+ Create Coupon</button>
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-[1fr_180px]">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code or coupon name..." className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900 outline-none focus:border-pink-500" />
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900"><option value="all">All types</option><option value="new_user">New user</option><option value="normal">Common</option></select>
        </div>
      </div>

      {error ? <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</div> : null}

      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        {loading ? <div className="p-8 text-center text-sm font-semibold text-slate-500">Loading customer coupons...</div> : filtered.length === 0 ? <div className="p-10 text-center"><p className="text-sm font-black text-slate-900">No customer coupons found</p><p className="mt-1 text-xs text-slate-500">Create a new-user or common coupon to show it in the customer app.</p></div> : <div className="overflow-x-auto"><table className="min-w-[980px] w-full text-left"><thead className="border-b border-slate-200 bg-slate-50"><tr className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500"><th className="px-5 py-4">Coupon</th><th className="px-5 py-4">Type</th><th className="px-5 py-4">Discount</th><th className="px-5 py-4">Usage</th><th className="px-5 py-4">Validity</th><th className="px-5 py-4">Status</th><th className="px-5 py-4 text-right">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">{filtered.map((coupon) => <tr key={coupon.id} className="align-top"><td className="px-5 py-4"><p className="font-black text-slate-950">{coupon.code}</p><p className="mt-1 text-xs font-semibold text-slate-500">{coupon.name}</p></td><td className="px-5 py-4"><span className={`rounded-full px-3 py-1.5 text-[10px] font-extrabold ${coupon.type === "new_user" ? "bg-pink-50 text-pink-700" : "bg-slate-100 text-slate-700"}`}>{coupon.type === "new_user" ? "New user" : "Common"}</span></td><td className="px-5 py-4"><p className="font-black text-slate-900">{coupon.discountType === "percentage" ? `${coupon.discountValue}%` : `₹${coupon.discountValue}`}</p><p className="mt-1 text-xs text-slate-500">Min ₹{coupon.minOrderValue}{coupon.maxDiscount != null ? ` · Max ₹${coupon.maxDiscount}` : ""}</p></td><td className="px-5 py-4 text-sm font-bold text-slate-700">{coupon.usedCount}{coupon.totalUsageLimit != null ? ` / ${coupon.totalUsageLimit}` : ""}<p className="mt-1 text-xs font-semibold text-slate-400">Per customer: {coupon.perCustomerLimit}</p></td><td className="px-5 py-4 text-xs font-semibold text-slate-600"><p>{formatDate(coupon.startAt)}</p><p className="mt-1">to {formatDate(coupon.endAt)}</p></td><td className="px-5 py-4"><span className={`rounded-full px-3 py-1.5 text-[10px] font-extrabold ${coupon.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{coupon.active ? "Active" : "Inactive"}</span></td><td className="px-5 py-4"><div className="flex justify-end gap-2"><button type="button" disabled={busyId === coupon.id} onClick={() => toggle(coupon)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">{coupon.active ? "Disable" : "Enable"}</button><button type="button" disabled={busyId === coupon.id} onClick={() => { setEditing(coupon); setShowForm(true); setError(null); }} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200 disabled:opacity-50">Edit</button><button type="button" disabled={busyId === coupon.id} onClick={() => remove(coupon)} className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50">Delete</button></div></td></tr>)}</tbody></table></div>}
      </div>

      {showForm ? <CustomerCouponForm coupon={editing} onSaved={handleSaved} onCancel={() => { setShowForm(false); setEditing(null); }} /> : null}
    </div>
  );
}
