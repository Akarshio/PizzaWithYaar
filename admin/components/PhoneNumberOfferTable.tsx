"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  createPhoneNumberOffer,
  getAdminMenu,
  getPhoneNumberOffers,
  sendPhoneNumberOfferPush,
  togglePhoneNumberOffer,
  updatePhoneNumberOffer,
  type CreatePhoneNumberOfferInput,
  type MenuItem,
  type PhoneNumberOffer,
  type PhoneNumberOfferAudience,
  type PhoneNumberOfferFulfillment,
  type PhoneNumberOfferSegment,
  type PhoneNumberOfferWeekday,
} from "@/lib/api";
import { useAdminOutlet } from "./AdminOutletProvider";

type FormState = {
  name: string;
  description: string;
  active: boolean;
  scope: "specific_outlet" | "all_outlets";
  outletId: string;
  mappingSourceOutletId: string;
  calculationMode: "direct" | "divisor";
  divisor: string;
  selectedProducts: string[];
  excludedProducts: string[];
  selectedCategories: string[];
  excludedCategories: string[];
  minEligibleOrderValue: string;
  maxEligibleOrderValue: string;
  audience: PhoneNumberOfferAudience;
  audienceSegment: PhoneNumberOfferSegment;
  totalUsageLimit: string;
  perCustomerLimit: string;
  deviceRedemptionRestriction: boolean;
  weekdays: PhoneNumberOfferWeekday[];
  startDate: string;
  endDate: string;
  dailyStartTime: string;
  dailyEndTime: string;
  fulfillmentTypes: PhoneNumberOfferFulfillment[];
  pushNotificationTitle: string;
  pushNotificationBody: string;
};

const weekdays: PhoneNumberOfferWeekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const weekdayLabels: Record<PhoneNumberOfferWeekday, string> = {
  monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun",
};

const today = () => {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
};

const emptyForm = (outletId = ""): FormState => ({
  name: "",
  description: "",
  active: false,
  scope: "specific_outlet",
  outletId,
  mappingSourceOutletId: outletId,
  calculationMode: "direct",
  divisor: "2",
  selectedProducts: [],
  excludedProducts: [],
  selectedCategories: [],
  excludedCategories: [],
  minEligibleOrderValue: "0",
  maxEligibleOrderValue: "",
  audience: "all",
  audienceSegment: "never_ordered",
  totalUsageLimit: "",
  perCustomerLimit: "",
  deviceRedemptionRestriction: false,
  weekdays: [...weekdays],
  startDate: today(),
  endDate: today(),
  dailyStartTime: "00:00",
  dailyEndTime: "23:59",
  fulfillmentTypes: ["delivery", "takeaway"],
  pushNotificationTitle: "",
  pushNotificationBody: "",
});

const toggleValue = <T extends string>(values: T[], value: T): T[] =>
  values.includes(value) ? values.filter((item) => item !== value) : [...values, value];

const audienceLabel = (offer: PhoneNumberOffer) => {
  if (offer.audience === "all") return "All customers";
  if (offer.audience === "new_users") return "New customers (account created in last 7 days)";
  if (offer.audience === "existing_customers") return "Existing customers (at least one actual order)";
  if (offer.audience === "inactive_30d") return "Inactive customers (no actual order in 30 days)";
  if (offer.audienceSegment === "never_ordered") return "Never Ordered (0 actual orders)";
  if (offer.audienceSegment === "frequent") return "Frequent (3+ actual orders)";
  if (offer.audienceSegment === "high_value") return "High Value (₹1,000+ actual lifetime spend)";
  return "Segment: not set";
};

export default function PhoneNumberOfferTable() {
  const { isOwner, outlets, selectedOutletId } = useAdminOutlet();
  const [offers, setOffers] = useState<PhoneNumberOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(() => emptyForm(selectedOutletId ?? ""));
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pushOffer, setPushOffer] = useState<PhoneNumberOffer | null>(null);
  const [pushSending, setPushSending] = useState(false);
  const pushInFlightRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);

  const menuOutletId = form.scope === "specific_outlet" ? form.outletId : form.mappingSourceOutletId;
  const visibleMenu = useMemo(
    () => menu.filter((item) => item.active && (form.scope !== "all_outlets" || Boolean(item.globalProductKey?.trim()))),
    [menu, form.scope],
  );
  const categories = useMemo(
    () => [...new Set(menu.filter((item) => item.active).map((item) => item.category.trim().toLowerCase()).filter(Boolean))].sort(),
    [menu],
  );

  const loadOffers = async () => {
    setLoading(true);
    setError(null);
    try { setOffers(await getPhoneNumberOffers()); }
    catch (loadError) { setError(loadError instanceof Error ? loadError.message : "Failed to load Phone Number Offers"); }
    finally { setLoading(false); }
  };

  useEffect(() => { void loadOffers(); }, []);

  useEffect(() => {
    if (!formOpen || !menuOutletId) { setMenu([]); return; }
    let current = true;
    setMenuLoading(true);
    void getAdminMenu(menuOutletId)
      .then((items) => { if (current) setMenu(items); })
      .catch((loadError) => { if (current) setError(loadError instanceof Error ? loadError.message : "Failed to load outlet menu"); })
      .finally(() => { if (current) setMenuLoading(false); });
    return () => { current = false; };
  }, [formOpen, menuOutletId]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm(selectedOutletId ?? outlets.find((outlet) => outlet.active)?._id ?? ""));
    setError(null);
    setSuccess(null);
    setFormOpen(true);
  };

  const openEdit = (offer: PhoneNumberOffer) => {
    setEditingId(offer._id);
    setForm({
      name: offer.name,
      description: offer.description ?? "",
      active: offer.active,
      scope: offer.scope,
      outletId: offer.outletId ?? "",
      mappingSourceOutletId: selectedOutletId ?? outlets.find((outlet) => outlet.active)?._id ?? "",
      calculationMode: offer.calculationMode,
      divisor: String(offer.divisor ?? 2),
      selectedProducts: offer.scope === "specific_outlet" ? (offer.selectedProducts ?? []) : (offer.selectedProductKeys ?? []),
      excludedProducts: offer.scope === "specific_outlet" ? (offer.excludedProducts ?? []) : (offer.excludedProductKeys ?? []),
      selectedCategories: offer.selectedCategories ?? [],
      excludedCategories: offer.excludedCategories ?? [],
      minEligibleOrderValue: String(offer.minEligibleOrderValue ?? 0),
      maxEligibleOrderValue: offer.maxEligibleOrderValue == null ? "" : String(offer.maxEligibleOrderValue),
      audience: offer.audience,
      audienceSegment: offer.audienceSegment ?? "never_ordered",
      totalUsageLimit: offer.totalUsageLimit == null ? "" : String(offer.totalUsageLimit),
      perCustomerLimit: offer.perCustomerLimit == null ? "" : String(offer.perCustomerLimit),
      deviceRedemptionRestriction: offer.deviceRedemptionRestriction === true,
      weekdays: offer.weekdays ?? [...weekdays],
      startDate: offer.startDate,
      endDate: offer.endDate,
      dailyStartTime: offer.dailyStartTime,
      dailyEndTime: offer.dailyEndTime,
      fulfillmentTypes: offer.fulfillmentTypes ?? ["delivery", "takeaway"],
      pushNotificationTitle: offer.pushNotificationTitle ?? "",
      pushNotificationBody: offer.pushNotificationBody ?? "",
    });
    setError(null);
    setSuccess(null);
    setFormOpen(true);
  };

  const buildPayload = (): CreatePhoneNumberOfferInput => ({
    name: form.name.trim(),
    description: form.description.trim(),
    active: form.active,
    scope: form.scope,
    outletId: form.scope === "specific_outlet" ? form.outletId : null,
    calculationMode: form.calculationMode,
    divisor: form.calculationMode === "divisor" ? Number(form.divisor) : null,
    selectedProducts: form.scope === "specific_outlet" ? form.selectedProducts : [],
    excludedProducts: form.scope === "specific_outlet" ? form.excludedProducts : [],
    selectedProductKeys: form.scope === "all_outlets" ? form.selectedProducts : [],
    excludedProductKeys: form.scope === "all_outlets" ? form.excludedProducts : [],
    selectedCategories: form.selectedCategories,
    excludedCategories: form.excludedCategories,
    minEligibleOrderValue: Number(form.minEligibleOrderValue || 0),
    maxEligibleOrderValue: form.maxEligibleOrderValue.trim() ? Number(form.maxEligibleOrderValue) : null,
    audience: form.audience,
    audienceSegment: form.audience === "segment" ? form.audienceSegment : null,
    totalUsageLimit: form.totalUsageLimit.trim() ? Number(form.totalUsageLimit) : null,
    perCustomerLimit: form.perCustomerLimit.trim() ? Number(form.perCustomerLimit) : null,
    deviceRedemptionRestriction: form.deviceRedemptionRestriction,
    weekdays: form.weekdays,
    startDate: form.startDate,
    endDate: form.endDate,
    dailyStartTime: form.dailyStartTime,
    dailyEndTime: form.dailyEndTime,
    fulfillmentTypes: form.fulfillmentTypes,
    pushNotificationTitle: form.pushNotificationTitle.trim(),
    pushNotificationBody: form.pushNotificationBody.trim(),
  });

  const handleSave = async () => {
    setError(null);
    setSuccess(null);
    if (!form.name.trim()) { setError("Offer name is required"); return; }
    if (form.scope === "specific_outlet" && !form.outletId) { setError("Select an outlet"); return; }
    if (form.scope === "all_outlets" && !form.mappingSourceOutletId) { setError("Select an outlet menu to choose mapped global products"); return; }
    if (form.calculationMode === "divisor" && (!Number.isInteger(Number(form.divisor)) || Number(form.divisor) <= 0)) { setError("Divisor must be a positive integer greater than zero"); return; }
    if (!form.weekdays.length || !form.fulfillmentTypes.length) { setError("Select at least one weekday and order type"); return; }
    setSaving(true);
    try {
      const payload = buildPayload();
      const saved = editingId ? await updatePhoneNumberOffer(editingId, payload) : await createPhoneNumberOffer(payload);
      setOffers((current) => editingId ? current.map((item) => item._id === saved._id ? saved : item) : [saved, ...current]);
      setFormOpen(false);
      setSuccess(editingId ? "Phone Number Offer updated." : "Phone Number Offer created.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Failed to save Phone Number Offer");
    } finally { setSaving(false); }
  };

  const handleToggle = async (offer: PhoneNumberOffer) => {
    setBusyId(offer._id); setError(null); setSuccess(null);
    try {
      const updated = await togglePhoneNumberOffer(offer._id, !offer.active);
      setOffers((current) => current.map((item) => item._id === updated._id ? updated : item));
      setSuccess(updated.active ? "Phone Number Offer activated." : "Phone Number Offer deactivated.");
    } catch (toggleError) { setError(toggleError instanceof Error ? toggleError.message : "Failed to update status"); }
    finally { setBusyId(null); }
  };

  const handleSendPush = async () => {
    if (!pushOffer || pushInFlightRef.current) return;
    pushInFlightRef.current = true;
    setPushSending(true); setError(null); setSuccess(null);
    try {
      const result = await sendPhoneNumberOfferPush(pushOffer._id);
      setSuccess(`Push sent to ${result.sent} device(s); ${result.failed} failed. Targeted ${result.targetedCustomers} customer(s).`);
      setPushOffer(null);
    } catch (pushError) { setError(pushError instanceof Error ? pushError.message : "Failed to send push notification"); }
    finally {
      pushInFlightRef.current = false;
      setPushSending(false);
    }
  };

  if (!isOwner) {
    return <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">Phone Number Offers are available to Owners only.</div>;
  }

  const targetValue = (item: MenuItem) => form.scope === "all_outlets" ? String(item.globalProductKey ?? "") : item._id;
  const targetLabel = (item: MenuItem) => form.scope === "all_outlets" ? `${item.name} · ${item.category} · ${item.globalProductKey}` : `${item.name} · ${item.category}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-sm text-zinc-500">Independent automatic promotion module</p><p className="mt-1 text-sm text-zinc-600">Discount is calculated from the authenticated customer's verified phone number on the backend.</p></div>
        <button onClick={openCreate} className="rounded-xl bg-pink-600 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-700">Create Offer</button>
      </div>

      {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}
      {success ? <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{success}</div> : null}

      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 px-5 py-4"><h2 className="font-semibold text-zinc-900">Phone Number Offers</h2></div>
        {loading ? <p className="p-6 text-sm text-zinc-500">Loading offers…</p> : offers.length === 0 ? <p className="p-6 text-sm text-zinc-500">No Phone Number Offers created yet.</p> : (
          <div className="divide-y divide-zinc-100">
            {offers.map((offer) => (
              <div key={offer._id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold text-zinc-900">{offer.name}</h3><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${offer.active ? "bg-green-100 text-green-700" : "bg-zinc-100 text-zinc-600"}`}>{offer.active ? "Active" : "Inactive"}</span><span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">{offer.scope === "all_outlets" ? "All Outlets" : "Specific Outlet"}</span><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${offer.deviceRedemptionRestriction ? "bg-amber-100 text-amber-800" : "bg-zinc-100 text-zinc-600"}`}>Device redemption: {offer.deviceRedemptionRestriction ? "ON" : "OFF"}</span></div>
                    <p className="mt-1 text-sm text-zinc-500">{offer.calculationMode === "direct" ? "Direct last-two-digit percentage" : `Last two digits ÷ ${offer.divisor}`} · {offer.startDate} to {offer.endDate} · {offer.dailyStartTime}–{offer.dailyEndTime} IST</p>
                    <p className="mt-1 text-xs text-zinc-500">{audienceLabel(offer)} · {offer.fulfillmentTypes.join(" + ")} · Usage {offer.usedCount}/{offer.totalUsageLimit ?? "Unlimited"} · Per customer {offer.perCustomerLimit ?? "Unlimited"}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => setDetailsId(detailsId === offer._id ? null : offer._id)} className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-semibold">Details</button>
                    <button onClick={() => openEdit(offer)} className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-semibold">Edit</button>
                    <button onClick={() => void handleToggle(offer)} disabled={busyId === offer._id} className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-semibold disabled:opacity-50">{busyId === offer._id ? "Saving…" : offer.active ? "Deactivate" : "Activate"}</button>
                    <button onClick={() => setPushOffer(offer)} className="rounded-lg bg-pink-600 px-3 py-2 text-xs font-semibold text-white">Send Push</button>
                  </div>
                </div>
                {detailsId === offer._id ? <div className="mt-4 grid gap-3 rounded-xl bg-zinc-50 p-4 text-xs text-zinc-600 md:grid-cols-3"><p><b>Eligible value:</b> ₹{offer.minEligibleOrderValue} min · {offer.maxEligibleOrderValue == null ? "No maximum" : `₹${offer.maxEligibleOrderValue} max`}</p><p><b>Weekdays:</b> {offer.weekdays.join(", ")}</p><p><b>Redemptions:</b> {offer.redemptionCount ?? offer.usedCount} · Customers used: {offer.customerUsageCount ?? "—"}</p><p><b>Device redemption restriction:</b> {offer.deviceRedemptionRestriction ? "ON" : "OFF"}</p><p><b>Selected products:</b> {[...(offer.selectedProducts ?? []), ...(offer.selectedProductKeys ?? [])].length || "All matching products"}</p><p><b>Selected categories:</b> {offer.selectedCategories.join(", ") || "All categories"}</p><p><b>Excluded targets:</b> {offer.excludedProducts.length + offer.excludedProductKeys.length + offer.excludedCategories.length}</p><p className="md:col-span-3"><b>Push:</b> {offer.pushNotificationTitle} — {offer.pushNotificationBody}</p></div> : null}
              </div>
            ))}
          </div>
        )}
      </div>

      {formOpen ? (
        <div className="fixed inset-0 z-[80] overflow-y-auto bg-black/40 p-4">
          <div className="mx-auto my-6 w-full max-w-5xl rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-5"><div><p className="text-xs font-semibold uppercase tracking-wide text-pink-600">Phone Number Offers</p><h2 className="mt-1 text-xl font-bold text-zinc-900">{editingId ? "Edit Offer" : "Create Offer"}</h2></div><button onClick={() => setFormOpen(false)} disabled={saving} className="rounded-lg border px-3 py-2 text-sm">Close</button></div>
            <div className="grid gap-5 p-6 md:grid-cols-2">
              <label className="space-y-1 text-sm font-medium">Offer name<input value={form.name} onChange={(e) => update("name", e.target.value)} className="w-full rounded-lg border px-3 py-2" maxLength={120}/></label>
              <label className="space-y-1 text-sm font-medium">Description<input value={form.description} onChange={(e) => update("description", e.target.value)} className="w-full rounded-lg border px-3 py-2" maxLength={500}/></label>

              <section className="space-y-3 rounded-xl border p-4 md:col-span-2"><h3 className="font-semibold">Calculation mode</h3><div className="flex flex-wrap gap-4 text-sm"><label className="flex items-center gap-2"><input type="radio" checked={form.calculationMode === "direct"} onChange={() => update("calculationMode", "direct")} />Direct last two digits</label><label className="flex items-center gap-2"><input type="radio" checked={form.calculationMode === "divisor"} onChange={() => update("calculationMode", "divisor")} />Divisor-based</label></div>{form.calculationMode === "divisor" ? <label className="block max-w-xs space-y-1 text-sm">Positive integer divisor<input type="number" min="1" step="1" value={form.divisor} onChange={(e) => update("divisor", e.target.value)} className="w-full rounded-lg border px-3 py-2"/></label> : <p className="text-xs text-zinc-500">Last two verified phone digits become the discount percentage. Ending in 00 is not eligible.</p>}</section>

              <section className="space-y-3 rounded-xl border p-4 md:col-span-2"><h3 className="font-semibold">Outlet scope</h3><div className="flex gap-5 text-sm"><label className="flex items-center gap-2"><input type="radio" checked={form.scope === "specific_outlet"} onChange={() => { update("scope", "specific_outlet"); update("selectedProducts", []); update("excludedProducts", []); }} />Specific Outlet</label><label className="flex items-center gap-2"><input type="radio" checked={form.scope === "all_outlets"} onChange={() => { update("scope", "all_outlets"); update("selectedProducts", []); update("excludedProducts", []); }} />All Outlets</label></div>{form.scope === "specific_outlet" ? <label className="block max-w-sm space-y-1 text-sm">Outlet<select value={form.outletId} onChange={(e) => update("outletId", e.target.value)} className="w-full rounded-lg border px-3 py-2"><option value="">Select outlet</option>{outlets.filter((o) => o.active).map((o) => <option key={o._id} value={o._id}>{o.code} — {o.name}</option>)}</select></label> : <label className="block max-w-sm space-y-1 text-sm">Menu to select stable global product keys<select value={form.mappingSourceOutletId} onChange={(e) => update("mappingSourceOutletId", e.target.value)} className="w-full rounded-lg border px-3 py-2"><option value="">Select outlet menu</option>{outlets.filter((o) => o.active).map((o) => <option key={o._id} value={o._id}>{o.code} — {o.name}</option>)}</select><span className="text-xs text-zinc-500">Only MenuItems with an existing globalProductKey are selectable. Backend checks cross-outlet mapping coverage before activation.</span></label>}</section>

              <section className="space-y-3 rounded-xl border p-4 md:col-span-2"><h3 className="font-semibold">Product and category targeting</h3><p className="text-xs text-zinc-500">Exclusions always win. If no products/categories are selected, all orderable items qualify except excluded targets.</p>{menuLoading ? <p className="text-sm text-zinc-500">Loading outlet menu…</p> : <div className="grid gap-4 md:grid-cols-2"><div><p className="mb-2 text-sm font-medium">Selected Products</p><div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border p-3">{visibleMenu.map((item) => { const value = targetValue(item); return <label key={item._id} className="flex items-start gap-2 text-xs"><input type="checkbox" checked={form.selectedProducts.includes(value)} onChange={() => update("selectedProducts", toggleValue(form.selectedProducts, value))}/><span>{targetLabel(item)}</span></label>; })}{visibleMenu.length === 0 ? <p className="text-xs text-zinc-400">No eligible mapped menu items in this outlet.</p> : null}</div></div><div><p className="mb-2 text-sm font-medium">Excluded Products</p><div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border p-3">{visibleMenu.map((item) => { const value = targetValue(item); return <label key={item._id} className="flex items-start gap-2 text-xs"><input type="checkbox" checked={form.excludedProducts.includes(value)} onChange={() => update("excludedProducts", toggleValue(form.excludedProducts, value))}/><span>{targetLabel(item)}</span></label>; })}</div></div><div><p className="mb-2 text-sm font-medium">Selected Categories</p><div className="max-h-40 space-y-2 overflow-y-auto rounded-lg border p-3">{categories.map((category) => <label key={category} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.selectedCategories.includes(category)} onChange={() => update("selectedCategories", toggleValue(form.selectedCategories, category))}/>{category}</label>)}</div></div><div><p className="mb-2 text-sm font-medium">Excluded Categories</p><div className="max-h-40 space-y-2 overflow-y-auto rounded-lg border p-3">{categories.map((category) => <label key={category} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.excludedCategories.includes(category)} onChange={() => update("excludedCategories", toggleValue(form.excludedCategories, category))}/>{category}</label>)}</div></div></div>}</section>

              <label className="space-y-1 text-sm font-medium">Minimum eligible subtotal (₹)<input type="number" min="0" value={form.minEligibleOrderValue} onChange={(e) => update("minEligibleOrderValue", e.target.value)} className="w-full rounded-lg border px-3 py-2"/></label>
              <label className="space-y-1 text-sm font-medium">Maximum eligible subtotal (₹) · blank = no maximum<input type="number" min="0" value={form.maxEligibleOrderValue} onChange={(e) => update("maxEligibleOrderValue", e.target.value)} className="w-full rounded-lg border px-3 py-2"/></label>

              <section className="space-y-3 rounded-xl border p-4 md:col-span-2"><h3 className="font-semibold">Customer audience</h3><select value={form.audience} onChange={(e) => update("audience", e.target.value as PhoneNumberOfferAudience)} className="w-full max-w-md rounded-lg border px-3 py-2 text-sm"><option value="all">All Customers</option><option value="new_users">New Customers (account created in last 7 days)</option><option value="existing_customers">Existing Customers (at least one actual order)</option><option value="inactive_30d">Inactive Customers (last actual order over 30 days ago)</option><option value="segment">Existing customer segment</option></select>{form.audience === "segment" ? <select value={form.audienceSegment} onChange={(e) => update("audienceSegment", e.target.value as PhoneNumberOfferSegment)} className="w-full max-w-md rounded-lg border px-3 py-2 text-sm"><option value="never_ordered">Never Ordered (0 actual orders)</option><option value="frequent">Frequent (3+ actual orders)</option><option value="high_value">High Value (₹1,000+ actual lifetime spend)</option></select> : null}<p className="text-xs leading-5 text-zinc-500">Audience rules use active customer accounts and actual customer-app orders: non-UPI orders count; UPI orders count only when paid. New = account created in the last 7 days. Existing = at least 1 actual order. Inactive = has ordered before, but has no actual order in the last 30 days. Never Ordered = 0 actual orders. Frequent = 3+ actual orders. High Value = lifetime sum of order totals is at least ₹1,000. For Specific Outlet offers, these audience rules are not restricted by prior order history at that outlet; Cart eligibility is validated separately.</p></section>

              <label className="space-y-1 text-sm font-medium">Total usage limit · blank = unlimited<input type="number" min="1" step="1" value={form.totalUsageLimit} onChange={(e) => update("totalUsageLimit", e.target.value)} className="w-full rounded-lg border px-3 py-2"/></label>
              <label className="space-y-1 text-sm font-medium">Per customer limit · blank = unlimited<input type="number" min="1" step="1" value={form.perCustomerLimit} onChange={(e) => update("perCustomerLimit", e.target.value)} className="w-full rounded-lg border px-3 py-2"/></label>

              <section className="space-y-3 rounded-xl border p-4 md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="font-semibold">Device Redemption Restriction</h3>
                    <p className="max-w-3xl text-xs leading-5 text-zinc-500">Allow only one successful redemption of this offer per Android device, even when different phone numbers or accounts are used.</p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-sm font-semibold">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={form.deviceRedemptionRestriction}
                      onChange={(e) => update("deviceRedemptionRestriction", e.target.checked)}
                      className="h-4 w-4 accent-pink-600"
                    />
                    {form.deviceRedemptionRestriction ? "ON" : "OFF"}
                  </label>
                </div>
                {form.deviceRedemptionRestriction ? (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
                    Device restriction will apply to future redemptions. Previous redemptions cannot be reliably assigned to devices. The backend HMAC secret must be configured before this setting can be saved as ON.
                  </div>
                ) : null}
              </section>

              <section className="space-y-3 rounded-xl border p-4 md:col-span-2"><h3 className="font-semibold">Schedule · Asia/Kolkata</h3><div className="grid gap-3 md:grid-cols-2"><label className="space-y-1 text-sm">Start date<input type="date" value={form.startDate} onChange={(e) => update("startDate", e.target.value)} className="w-full rounded-lg border px-3 py-2"/></label><label className="space-y-1 text-sm">End date<input type="date" value={form.endDate} onChange={(e) => update("endDate", e.target.value)} className="w-full rounded-lg border px-3 py-2"/></label><label className="space-y-1 text-sm">Daily start time<input type="time" value={form.dailyStartTime} onChange={(e) => update("dailyStartTime", e.target.value)} className="w-full rounded-lg border px-3 py-2"/></label><label className="space-y-1 text-sm">Daily end time<input type="time" value={form.dailyEndTime} onChange={(e) => update("dailyEndTime", e.target.value)} className="w-full rounded-lg border px-3 py-2"/></label></div><div className="flex flex-wrap gap-3">{weekdays.map((day) => <label key={day} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.weekdays.includes(day)} onChange={() => update("weekdays", toggleValue(form.weekdays, day))}/>{weekdayLabels[day]}</label>)}</div></section>

              <section className="space-y-3 rounded-xl border p-4 md:col-span-2"><h3 className="font-semibold">Eligible order types</h3><div className="flex flex-wrap gap-5 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={form.fulfillmentTypes.includes("delivery")} onChange={() => update("fulfillmentTypes", toggleValue(form.fulfillmentTypes, "delivery"))}/>Home Delivery</label><label className="flex items-center gap-2"><input type="checkbox" checked={form.fulfillmentTypes.includes("takeaway")} onChange={() => update("fulfillmentTypes", toggleValue(form.fulfillmentTypes, "takeaway"))}/>Takeaway</label></div></section>

              <section className="space-y-3 rounded-xl border p-4 md:col-span-2"><h3 className="font-semibold">Manual Push Notification</h3><label className="block space-y-1 text-sm">Push title<input value={form.pushNotificationTitle} onChange={(e) => update("pushNotificationTitle", e.target.value)} maxLength={80} className="w-full rounded-lg border px-3 py-2"/></label><label className="block space-y-1 text-sm">Push message<textarea value={form.pushNotificationBody} onChange={(e) => update("pushNotificationBody", e.target.value)} maxLength={240} rows={3} className="w-full rounded-lg border px-3 py-2"/></label><p className="text-xs text-zinc-500">Saving or activating the offer never sends a notification. Use the separate Send Push action after saving.</p></section>

              <div className="md:col-span-2 space-y-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={(e) => update("active", e.target.checked)}/>Activate offer after saving</label><p className="text-xs text-amber-700">New offers are inactive by default. Direct mode can grant up to 99% off, so review the configuration before activating. Existing offer status is preserved when editing unless you change this checkbox.</p></div>
            </div>
            <div className="flex justify-end gap-3 border-t border-zinc-200 px-6 py-5"><button onClick={() => setFormOpen(false)} disabled={saving} className="rounded-xl border px-5 py-3 text-sm font-semibold">Cancel</button><button onClick={() => void handleSave()} disabled={saving} className="rounded-xl bg-pink-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : editingId ? "Save Changes" : "Create Offer"}</button></div>
          </div>
        </div>
      ) : null}

      {pushOffer ? (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4"><div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"><p className="text-xs font-semibold uppercase tracking-wide text-pink-600">Manual Push Notification</p><h2 className="mt-1 text-xl font-bold">Send {pushOffer.name}?</h2><p className="mt-2 text-sm text-zinc-500">This sends only to the offer's configured customer audience and active registered device tokens. Product/cart eligibility is checked when the customer opens the Cart.</p><div className="mt-4 rounded-xl bg-zinc-50 p-4"><p className="font-semibold">{pushOffer.pushNotificationTitle || "No title configured"}</p><p className="mt-1 text-sm text-zinc-600">{pushOffer.pushNotificationBody || "No message configured"}</p><p className="mt-3 text-xs text-zinc-500">Audience: {audienceLabel(pushOffer)}</p></div><div className="mt-6 flex justify-end gap-3"><button onClick={() => setPushOffer(null)} disabled={pushSending} className="rounded-xl border px-4 py-2 text-sm">Cancel</button><button onClick={() => void handleSendPush()} disabled={pushSending} className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{pushSending ? "Sending…" : "Confirm Send Push"}</button></div></div></div>
      ) : null}
    </div>
  );
}
