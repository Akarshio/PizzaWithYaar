"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAdminOutlet } from "@/components/AdminOutletProvider";
import { notificationApi, uploadNotificationImage, type Audience, type Campaign } from "./notificationApi";

type Section = "overview" | "campaigns" | "automations" | "reviews" | "history" | "templates";
type AutomationForm = { enabled: boolean; scheduleTime: string; title: string; body: string; audience: Audience; imageUrl: string; imageAssetKey: string };
type Metrics = { campaigns: number; scheduled: number; sent: number; enabledAutomations: number; historyEntries: number; activeCustomers: number; activeDevices: number; uniqueFcmRecipients: number; fcmAcceptedCount: number; fcmFailureCount: number };
type Automation = { _id: string; outletId: string | { _id: string }; type: string; enabled: boolean; scheduleTime: string; title: string; body: string; nextRunAt?: string | null; audience: Audience; imageUrl?: string; imageAssetKey?: string };
type ReviewSettings = { _id: string; outletId: string | { _id: string }; enabled: boolean; delayMinutes: number; title?: string; body?: string };
type HistoryEntry = { _id: string; title: string; body: string; category: string; status: string; scope?: string; sentAt: string; recipientCount: number; deviceCount: number; deliveredCount: number; acceptedByFcmCount?: number; deviceDeliveredCount?: number; queuedCount?: number; submittedToFcmCount?: number; failedCount: number; outletId?: { name: string; code: string } | null };
type Template = { id: string; title: string; body: string; category: string };

const audienceOptions = [
  ["existing_customers", "Existing Customers (qualifying orders at selected outlet(s))"],
  ["first_time_buyers", "First-time Buyers (1 qualifying order)"],
  ["repeat_customers", "Repeat Customers (2+ qualifying orders)"],
  ["frequent_customers", "Frequent Customers"],
  ["high_value_customers", "High-value Customers"],
  ["lapsed_customers", "Lapsed Customers"],
] as const;

const legacyAudienceLabels: Record<string, string> = {
  all_customers: "All Customers (disabled: requires qualifying outlet orders)",
  new_signups: "New Signups (disabled: signup-only targeting is not allowed)",
  new_never_ordered: "New + Never Ordered (disabled)",
  never_ordered: "Never Ordered (disabled)",
  selected_outlet_customers: "Customers of Selected Outlet (legacy; choose Existing Customers)",
  never_ordered_selected_outlet: "Never Ordered at Selected Outlet (disabled)",
};
const defaultAudience = (): Audience => ({ type: "existing_customers" });
const defaultShopForm = (): AutomationForm => ({ enabled: false, scheduleTime: "11:00", title: "Good morning from Pizza With Yaar!", body: "We are open and ready to serve your favourites.", audience: defaultAudience(), imageUrl: "", imageAssetKey: "" });
const defaultDinnerForm = (): AutomationForm => ({ enabled: false, scheduleTime: "18:00", title: "Dinner time with Pizza With Yaar!", body: "Make dinner delicious. Order your favourites now.", audience: defaultAudience(), imageUrl: "", imageAssetKey: "" });
const defaultReviewForm = () => ({ enabled: false, delayMinutes: 45, title: "Enjoyed your Pizza With Yaar order?", body: "Share your experience and help us serve you better." });
const formatDate = (value?: string | null) => value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "—";
const fmt = (value?: number) => Number(value ?? 0).toLocaleString("en-IN");
const toIndiaDateTimeLocal = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "00";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
};
const indiaDateTimeLocalToIso = (value: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("Choose a valid India date and time");
  const [, year, month, day, hour, minute] = match;
  const instant = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)) - 330 * 60_000);
  if (!Number.isFinite(instant.getTime())) throw new Error("Choose a valid India date and time");
  return instant.toISOString();
};
const cx = (...values: Array<string | false | undefined>) => values.filter(Boolean).join(" ");

function PageHeader({ title, description }: { title: string; description: string }) {
  return <div className="mb-7"><p className="text-xs font-black uppercase tracking-[0.18em] text-[#cf1f68]">Customer engagement</p><h1 className="mt-2 text-3xl font-black text-[#241735]">{title}</h1><p className="mt-2 max-w-3xl text-sm text-slate-600">{description}</p></div>;
}

function Panel({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return <section className="rounded-2xl border border-[#eadce7] bg-white p-5 shadow-sm"><div className="mb-4"><h2 className="text-base font-extrabold text-[#241735]">{title}</h2>{description ? <p className="mt-1 text-xs text-slate-500">{description}</p> : null}</div>{children}</section>;
}

function AudienceFields({ value, onChange }: { value: Audience; onChange: (value: Audience) => void }) {
  const update = (patch: Partial<Audience>) => onChange({ ...value, ...patch });
  const isLegacyAudience = !audienceOptions.some(([key]) => key === value.type);
  return <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-xs font-bold text-slate-600">Audience segment<select value={value.type} onChange={event => onChange({ type: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800">{isLegacyAudience ? <option value={value.type} disabled>{legacyAudienceLabels[value.type] ?? `Unsupported legacy audience: ${value.type}`}</option> : null}{audienceOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    {value.type === "frequent_customers" ? <label className="text-xs font-bold text-slate-600">Minimum qualifying orders<input type="number" min={2} max={10000} value={value.minOrders ?? 5} onChange={event => update({ minOrders: Number(event.target.value) })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label> : null}
    {value.type === "high_value_customers" ? <label className="text-xs font-bold text-slate-600">Lifetime spend threshold (₹)<input type="number" min={0} value={value.lifetimeSpend ?? 1000} onChange={event => update({ lifetimeSpend: Number(event.target.value) })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label> : null}
    {value.type === "lapsed_customers" ? <label className="text-xs font-bold text-slate-600">Days since last qualifying order<select value={value.lapsedDays ?? 30} onChange={event => update({ lapsedDays: Number(event.target.value) })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"><option value={30}>30 days</option><option value={60}>60 days</option><option value={90}>90 days</option></select></label> : null}
    <label className="text-xs font-bold text-slate-600">Platform filter<select value={value.platform ?? ""} onChange={event => update({ platform: (event.target.value || undefined) as Audience["platform"] })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"><option value="">All supported platforms</option><option value="android">Android</option></select></label>
    <label className="text-xs font-bold text-slate-600">City in qualifying order address<input value={value.city ?? ""} onChange={event => update({ city: event.target.value || undefined })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="Optional city from order" /></label>
    <label className="text-xs font-bold text-slate-600">State in qualifying order address<input value={value.state ?? ""} onChange={event => update({ state: event.target.value || undefined })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="Optional state from order" /></label>
    <label className="text-xs font-bold text-slate-600">Pincode in qualifying order address<input maxLength={6} value={value.pincode ?? ""} onChange={event => update({ pincode: event.target.value || undefined })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="6-digit order pincode" /></label>
    <label className="text-xs font-bold text-slate-600">Coupon previously used<input value={value.couponUsed ?? ""} onChange={event => update({ couponUsed: event.target.value || undefined })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="Coupon code" /></label>
    <label className="text-xs font-bold text-slate-600">Product / category purchased<input value={value.productOrCategory ?? ""} onChange={event => update({ productOrCategory: event.target.value || undefined })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="Product name" /></label>
    <label className="text-xs font-bold text-slate-600">Fulfilment preference<select value={value.fulfillmentType ?? ""} onChange={event => update({ fulfillmentType: (event.target.value || undefined) as Audience["fulfillmentType"] })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"><option value="">Any fulfilment</option><option value="delivery">Delivery</option><option value="takeaway">Takeaway</option></select></label>
  </div>;
}

function ImagePicker({ value, onChange }: { value?: { imageUrl: string; imageAssetKey: string }; onChange: (value: { imageUrl: string; imageAssetKey: string } | undefined) => void }) {
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const handle = async (file?: File) => {
    if (!file) return;
    setUploading(true); setMessage("Optimizing and uploading WebP…");
    try {
      const uploaded = await uploadNotificationImage(file);
      const previousAssetKey = value?.imageAssetKey;
      onChange({ imageUrl: uploaded.imageUrl, imageAssetKey: uploaded.assetKey });
      if (previousAssetKey && previousAssetKey !== uploaded.assetKey) {
        void notificationApi.cleanupAsset(previousAssetKey).catch(() => undefined);
      }
      setMessage(`Optimized WebP · ${Math.round(uploaded.size / 1024)} KB`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Image upload failed"); }
    finally { setUploading(false); }
  };
  return <div className="rounded-xl border border-dashed border-slate-300 p-3">
    <div className="flex flex-wrap items-center gap-3"><label className="inline-flex cursor-pointer items-center rounded-lg bg-slate-100 px-3 py-2 text-xs font-extrabold text-slate-700 hover:bg-slate-200">{uploading ? "Uploading…" : "Choose optional image"}<input disabled={uploading} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={event => void handle(event.target.files?.[0])} /></label>{value?.imageUrl ? <button type="button" onClick={() => { const key = value?.imageAssetKey; onChange(undefined); if (key) void notificationApi.cleanupAsset(key).catch(() => undefined); }} className="text-xs font-bold text-rose-600">Remove image</button> : null}<span className="text-[11px] text-slate-500">JPEG / PNG / WebP · resized to 1600 px · actual WebP · max 350 KB</span></div>
    {value?.imageUrl ? <img src={value.imageUrl} alt="Notification preview" className="mt-3 max-h-36 max-w-xs rounded-lg border border-slate-200 object-contain" /> : null}
    {message ? <p className="mt-2 text-xs text-slate-500">{message}</p> : null}
  </div>;
}

export default function NotificationManagement({ section }: { section: Section }) {
  const { isOwner, isManager, outlets, outletId, selectedOutletId, setSelectedOutletId } = useAdminOutlet();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [reviewSettings, setReviewSettings] = useState<ReviewSettings[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [scopeAll, setScopeAll] = useState(false);
  const [audience, setAudience] = useState<Audience>(defaultAudience());
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState("offers_deals_flash_sales");
  const [couponCode, setCouponCode] = useState("");
  const [discountInfo, setDiscountInfo] = useState("");
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const [appDestination, setAppDestination] = useState("");
  const [image, setImage] = useState<{ imageUrl: string; imageAssetKey: string }>();
  const [scheduledAt, setScheduledAt] = useState("");
  const [audiencePreview, setAudiencePreview] = useState<{ audienceSize: number; activeDeviceCount: number; uniqueRecipientCount: number; excludedCustomerCount: number; excludedDeviceCount: number; selectedOutletIds: string[]; scope?: string } | null>(null);
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null);
  const [shopForm, setShopForm] = useState<AutomationForm>(defaultShopForm());
  const [dinnerForm, setDinnerForm] = useState<AutomationForm>(defaultDinnerForm());
  const [reviewForm, setReviewForm] = useState(defaultReviewForm());
  const [settingsOutletKey, setSettingsOutletKey] = useState("");
  const [outletSettingsLoading, setOutletSettingsLoading] = useState(false);
  const currentOutletKey = useRef("");
  const loadRequestSequence = useRef(0);
  const requestContextKey = useRef("");

  const effectiveOutletId = outletId ?? selectedOutletId ?? "";
  const scopeQuery = isManager || !scopeAll ? `?outletId=${encodeURIComponent(effectiveOutletId)}` : "?outletId=all";
  const campaignOutletIds = useMemo(() => scopeAll && isOwner ? outlets.filter(item => item.active).map(item => item._id) : (effectiveOutletId ? [effectiveOutletId] : []), [scopeAll, isOwner, outlets, effectiveOutletId]);
  const campaignOutletNames = useMemo(() => {
    if (isManager) return ["Assigned outlet"];
    return outlets.filter(item => campaignOutletIds.includes(item._id)).map(item => item.name);
  }, [isManager, outlets, campaignOutletIds]);
  const audienceFilterSummary = useMemo(() => Object.entries(audience)
    .filter(([key, value]) => key !== "type" && value !== undefined && value !== "")
    .map(([key, value]) => `${key.replace(/[A-Z]/g, letter => ` ${letter.toLowerCase()}`)}: ${String(value)}`)
    .join(" · ") || "No additional filters", [audience]);

  useLayoutEffect(() => {
    currentOutletKey.current = effectiveOutletId;
    loadRequestSequence.current += 1;
    // Never let Outlet A's form values or response data remain visible while Outlet B loads.
    setShopForm(defaultShopForm());
    setDinnerForm(defaultDinnerForm());
    setReviewForm(defaultReviewForm());
    setAutomations([]);
    setReviewSettings([]);
    setCampaigns([]);
    setHistory([]);
    setMetrics(null);
    setSettingsOutletKey("");
    setOutletSettingsLoading(section === "automations" || section === "reviews");
    setAudience(defaultAudience());
    setAudiencePreview(null);
    setEditingCampaignId(null);
    setTitle(""); setBody(""); setCouponCode(""); setDiscountInfo(""); setCtaLabel(""); setCtaUrl("");
    setAppDestination(""); setImage(undefined); setScheduledAt(""); setScopeAll(false);
  }, [effectiveOutletId, section]);

  useLayoutEffect(() => {
    requestContextKey.current = `${section}::${effectiveOutletId}::${scopeQuery}`;
    loadRequestSequence.current += 1;
  }, [section, effectiveOutletId, scopeQuery]);

  const load = useCallback(async () => {
    if (!effectiveOutletId && !isOwner) return;
    const requestedOutletId = effectiveOutletId;
    const requestedScopeQuery = scopeQuery;
    const requestedContext = `${section}::${requestedOutletId}::${requestedScopeQuery}`;
    const requestId = ++loadRequestSequence.current;
    const isCurrentRequest = () =>
      requestId === loadRequestSequence.current &&
      currentOutletKey.current === requestedOutletId &&
      requestContextKey.current === requestedContext;

    setLoading(true); setError("");
    if (section === "automations" || section === "reviews") setOutletSettingsLoading(true);
    try {
      if (section === "overview") {
        const result = await notificationApi.get<Metrics>(`/overview${requestedScopeQuery}`);
        if (!isCurrentRequest()) return;
        setMetrics(result);
      }
      if (section === "campaigns") {
        const rows = await notificationApi.get<Campaign[]>(`/campaigns${requestedScopeQuery}`);
        if (!isCurrentRequest()) return;
        setCampaigns(rows);
      }
      if (section === "automations") {
        const rows = await notificationApi.get<Automation[]>(`/automations${requestedScopeQuery}`);
        if (!isCurrentRequest()) return;
        setAutomations(rows);
        const shop = rows.find(item => item.type === "shop_opening");
        const dinner = rows.find(item => item.type === "dinner");
        setShopForm(shop ? { enabled: shop.enabled, scheduleTime: shop.scheduleTime, title: shop.title, body: shop.body, audience: shop.audience ?? defaultAudience(), imageUrl: shop.imageUrl ?? "", imageAssetKey: shop.imageAssetKey ?? "" } : defaultShopForm());
        setDinnerForm(dinner ? { enabled: dinner.enabled, scheduleTime: dinner.scheduleTime, title: dinner.title, body: dinner.body, audience: dinner.audience ?? defaultAudience(), imageUrl: dinner.imageUrl ?? "", imageAssetKey: dinner.imageAssetKey ?? "" } : defaultDinnerForm());
        setSettingsOutletKey(requestedOutletId);
      }
      if (section === "reviews") {
        const rows = await notificationApi.get<ReviewSettings[]>(`/review-settings${requestedScopeQuery}`);
        if (!isCurrentRequest()) return;
        setReviewSettings(rows);
        const current = rows.find(item => typeof item.outletId === "string" ? item.outletId === requestedOutletId : item.outletId?._id === requestedOutletId);
        setReviewForm(current ? {
          enabled: current.enabled, delayMinutes: current.delayMinutes,
          title: current.title || defaultReviewForm().title,
          body: current.body || defaultReviewForm().body,
        } : defaultReviewForm());
        setSettingsOutletKey(requestedOutletId);
      }
      if (section === "history") {
        const rows = await notificationApi.get<HistoryEntry[]>(`/history${requestedScopeQuery}`);
        if (!isCurrentRequest()) return;
        setHistory(rows);
      }
      if (section === "templates") {
        const rows = await notificationApi.get<Template[]>("/templates");
        if (!isCurrentRequest()) return;
        setTemplates(rows);
      }
    } catch (loadError) {
      if (isCurrentRequest()) setError(loadError instanceof Error ? loadError.message : "Could not load notifications");
    } finally {
      if (isCurrentRequest()) {
        setLoading(false);
        setOutletSettingsLoading(false);
      }
    }
  }, [section, scopeQuery, effectiveOutletId, isOwner]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (section !== "campaigns" || typeof window === "undefined") return;
    const templateId = new URLSearchParams(window.location.search).get("template");
    if (!templateId) return;
    const contextAtRequest = requestContextKey.current;
    void notificationApi.get<Template[]>("/templates").then(rows => {
      if (requestContextKey.current !== contextAtRequest || currentOutletKey.current !== effectiveOutletId) return;
      const template = rows.find(item => item.id === templateId);
      if (!template) return;
      setTitle(template.title); setBody(template.body); setCategory(template.category);
      setEditingCampaignId(null); setAudience(defaultAudience());
      window.history.replaceState({}, "", "/admin/notifications/campaigns");
    }).catch(() => undefined);
  }, [section, effectiveOutletId]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(""); setNotice("");
    try { await action(); }
    catch (actionError) { setError(actionError instanceof Error ? actionError.message : "Notification action failed"); }
    finally { setBusy(false); }
  };

  const previewAudience = async () => run(async () => {
    const outletAtRequest = currentOutletKey.current;
    const contextAtRequest = requestContextKey.current;
    const outletIdsAtRequest = [...campaignOutletIds];
    const allOutletsAtRequest = scopeAll && isOwner;
    const result = await notificationApi.post<{ audienceSize: number; activeDeviceCount: number; uniqueRecipientCount: number; excludedCustomerCount: number; excludedDeviceCount: number; selectedOutletIds: string[]; scope?: string }>("/audience/preview", {
      audience, outletIds: outletIdsAtRequest, allOutlets: allOutletsAtRequest,
    });
    if (currentOutletKey.current !== outletAtRequest || requestContextKey.current !== contextAtRequest) return;
    setAudiencePreview(result);
  });

  const createCampaign = async (mode: "draft" | "scheduled" | "send") => run(async () => {
    if (!campaignOutletIds.length) throw new Error("Select an active outlet first");
    const outletAtRequest = currentOutletKey.current;
    const contextAtRequest = requestContextKey.current;
    const outletIdsAtRequest = [...campaignOutletIds];
    const allOutletsAtRequest = scopeAll && isOwner;
    const ensureCurrentOutlet = () => {
      if (currentOutletKey.current !== outletAtRequest || requestContextKey.current !== contextAtRequest) {
        throw new Error("The selected outlet changed. Review the new outlet scope and try again.");
      }
    };
    let sendPreview = audiencePreview;
    if (mode === "send") {
      sendPreview = await notificationApi.post<{ audienceSize: number; activeDeviceCount: number; uniqueRecipientCount: number; excludedCustomerCount: number; excludedDeviceCount: number; selectedOutletIds: string[]; scope?: string }>("/audience/preview", {
        audience, outletIds: outletIdsAtRequest, allOutlets: allOutletsAtRequest,
      });
      ensureCurrentOutlet();
      setAudiencePreview(sendPreview);
      const outletNames = isManager ? "Assigned outlet" : outlets.filter(item => sendPreview!.selectedOutletIds.includes(item._id)).map(item => item.name).join(", ");
      const segment = audienceOptions.find(([key]) => key === audience.type)?.[1] ?? audience.type;
      if (!window.confirm(`Send this notification now?\n\nAudience: ${segment}\nFilters: ${audienceFilterSummary}\nEligible customer accounts: ${fmt(sendPreview.audienceSize)}\nActive registered devices: ${fmt(sendPreview.activeDeviceCount)}\nUnique FCM recipients: ${fmt(sendPreview.uniqueRecipientCount)}\nExcluded customers/devices: ${fmt(sendPreview.excludedCustomerCount)} / ${fmt(sendPreview.excludedDeviceCount)}\nSelected outlet(s): ${scopeAll ? "All Outlets" : outletNames || sendPreview.selectedOutletIds.length}`)) return;
    }
    const payload = {
      title, body, category, audience, outletIds: outletIdsAtRequest, allOutlets: allOutletsAtRequest,
      couponCode, discountInfo, ctaLabel, ctaUrl: category === "app_update" ? "https://play.google.com/store/apps/details?id=com.pizzawithyaar" : ctaUrl,
      appDestination, imageUrl: image?.imageUrl ?? "", imageAssetKey: image?.imageAssetKey ?? "",
      scheduledAt: mode === "scheduled" ? indiaDateTimeLocalToIso(scheduledAt) : null,
    };
    let campaign: Campaign;
    ensureCurrentOutlet();
    if (editingCampaignId) {
      campaign = await notificationApi.patch<Campaign>(`/campaigns/${editingCampaignId}`, payload);
    } else {
      campaign = await notificationApi.post<Campaign>("/campaigns", { ...payload, mode: mode === "scheduled" ? "scheduled" : "draft" });
    }
    ensureCurrentOutlet();
    if (mode === "send") {
      await notificationApi.post(`/campaigns/${campaign._id}/send`, {});
      ensureCurrentOutlet();
      setNotice("Campaign submitted to the notification sender.");
    } else setNotice(mode === "scheduled" ? "Campaign scheduled." : "Draft saved.");
    setEditingCampaignId(null); setTitle(""); setBody(""); setCouponCode(""); setDiscountInfo(""); setCtaLabel(""); setCtaUrl(""); setScheduledAt(""); setImage(undefined); setAudience(defaultAudience()); setAudiencePreview(null);
    await load();
  });

  const editCampaign = (item: Campaign) => {
    const ids = (item.outletIds ?? []).map(outlet => outlet._id);
    const all = isOwner && item.allOutlets === true;
    setScopeAll(all);
    if (!all && ids[0] && isOwner) setSelectedOutletId(ids[0]);
    setEditingCampaignId(item._id);
    setTitle(item.title); setBody(item.body); setCategory(item.category);
    setCouponCode(item.couponCode ?? ""); setDiscountInfo(item.discountInfo ?? "");
    setAudience(item.audience ?? defaultAudience()); setCtaLabel(item.ctaLabel ?? ""); setCtaUrl(item.ctaUrl ?? "");
    setAppDestination(item.appDestination ?? ""); setImage(item.imageUrl ? { imageUrl: item.imageUrl, imageAssetKey: item.imageAssetKey ?? "" } : undefined);
    setScheduledAt(item.scheduledAt ? toIndiaDateTimeLocal(item.scheduledAt) : "");
    setAudiencePreview(null);
  };

  const cancelCampaign = async (campaignId: string) => run(async () => {
    if (!window.confirm("Cancel this scheduled campaign?")) return;
    const outletAtRequest = currentOutletKey.current;
    const contextAtRequest = requestContextKey.current;
    await notificationApi.post(`/campaigns/${campaignId}/cancel`, {});
    if (currentOutletKey.current !== outletAtRequest || requestContextKey.current !== contextAtRequest) return;
    setNotice("Scheduled campaign cancelled."); await load();
  });

  const saveAutomation = async (type: "shop_opening" | "dinner", form: AutomationForm) => run(async () => {
    const outletAtRequest = effectiveOutletId;
    if (!outletAtRequest || currentOutletKey.current !== outletAtRequest) throw new Error("Select an outlet first");
    if (outletSettingsLoading || settingsOutletKey !== outletAtRequest) throw new Error("Wait for the selected outlet settings to finish loading");
    const contextAtRequest = requestContextKey.current;
    await notificationApi.put(`/automations/${type}`, { ...form, outletId: outletAtRequest });
    if (currentOutletKey.current !== outletAtRequest || requestContextKey.current !== contextAtRequest) return;
    setNotice(`${type === "shop_opening" ? "Shop Opening" : "Dinner"} automation saved. It will run only at its next scheduled time.`);
    await load();
  });

  const saveReview = async () => run(async () => {
    const outletAtRequest = effectiveOutletId;
    if (!outletAtRequest || currentOutletKey.current !== outletAtRequest) throw new Error("Select an outlet first");
    if (outletSettingsLoading || settingsOutletKey !== outletAtRequest) throw new Error("Wait for the selected outlet settings to finish loading");
    const contextAtRequest = requestContextKey.current;
    await notificationApi.put("/review-settings", { ...reviewForm, outletId: outletAtRequest });
    if (currentOutletKey.current !== outletAtRequest || requestContextKey.current !== contextAtRequest) return;
    setNotice("Feedback & Review settings saved."); await load();
  });

  const pageTitles: Record<Section, [string, string]> = {
    overview: ["Notification Overview", "Monitor customer-facing campaigns, scheduled sends, daily automations and review prompts."],
    campaigns: ["Campaign Management", "Create promotional, coupon, menu, store and app update notifications. Preview audience reach before sending."],
    automations: ["Daily Automations", "Configure the daily Shop Opening and Dinner notifications for the selected outlet."],
    reviews: ["Feedback & Review Settings", "Send one review reminder after an eligible completed Customer App order."],
    history: ["Notification History", "Review campaign, automation and review reminder delivery summaries."],
    templates: ["Message Templates", "Start with an editable message template, then choose the audience and outlet scope."],
  };

  return <div>
    <PageHeader title={pageTitles[section][0]} description={pageTitles[section][1]} />
    {(error || notice) ? <div className={cx("mb-5 rounded-xl border px-4 py-3 text-sm font-semibold", error ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-700")}>{error || notice}</div> : null}
    {loading ? <div className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">Loading notification management…</div> : null}
    {!loading && section === "overview" ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[
      ["Campaigns", metrics?.campaigns], ["Scheduled", metrics?.scheduled], ["Enabled Automations", metrics?.enabledAutomations], ["History Entries", metrics?.historyEntries], ["Customers with qualifying outlet orders", metrics?.activeCustomers], ["Active registered devices", metrics?.activeDevices], ["Unique FCM recipients", metrics?.uniqueFcmRecipients], ["Messages accepted by FCM", metrics?.fcmAcceptedCount], ["FCM failures", metrics?.fcmFailureCount],
    ].map(([label, value]) => <div key={String(label)} className="rounded-2xl border border-[#eadce7] bg-white p-5 shadow-sm"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-3 text-3xl font-black text-[#241735]">{fmt(Number(value ?? 0))}</p></div>)}</div> : null}

    {!loading && section === "campaigns" ? <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(420px,.9fr)]">
      <Panel title="Create Campaign" description="Sending is explicit. Saving a draft or typing a message never sends a push.">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold text-slate-600">Campaign category<select value={category} onChange={event => setCategory(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"><option value="offers_deals_flash_sales">Offers, Deals & Flash Sales</option><option value="coupon_announcement">Coupon Announcement</option><option value="menu_launch">Menu Launch</option><option value="store_alert">Store-specific Alert</option><option value="app_update">App Update Alert</option><option value="other">Other</option></select></label>
          {isOwner ? <label className="flex items-center gap-2 self-end rounded-xl border border-slate-200 px-3 py-3 text-xs font-bold text-slate-700"><input type="checkbox" checked={scopeAll} onChange={event => setScopeAll(event.target.checked)} /> All active outlets</label> : <p className="self-end rounded-xl bg-slate-50 px-3 py-3 text-xs font-semibold text-slate-600">Manager scope: assigned outlet only</p>}
        </div>
        <label className="mt-4 block text-xs font-bold text-slate-600">Notification title<input maxLength={80} value={title} onChange={event => setTitle(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="e.g. Weekend Pizza Deal" /></label>
        <label className="mt-3 block text-xs font-bold text-slate-600">Message<input maxLength={240} value={body} onChange={event => setBody(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="Write a short customer notification" /></label>
        {category === "coupon_announcement" ? <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold text-slate-600">Coupon code<input required maxLength={40} value={couponCode} onChange={event => setCouponCode(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="e.g. YAAR80" /></label><label className="text-xs font-bold text-slate-600">Discount information<input required maxLength={120} value={discountInfo} onChange={event => setDiscountInfo(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="e.g. ₹80 off on orders above ₹200" /></label></div> : null}
        <div className="mt-4"><ImagePicker value={image} onChange={setImage} /></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold text-slate-600">CTA label (optional)<input maxLength={40} value={category === "app_update" ? "Update App" : ctaLabel} disabled={category === "app_update"} onChange={event => setCtaLabel(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="Order Now" /></label>
          <label className="text-xs font-bold text-slate-600">CTA HTTPS URL (optional)<input value={category === "app_update" ? "https://play.google.com/store/apps/details?id=com.pizzawithyaar" : ctaUrl} disabled={category === "app_update"} onChange={event => setCtaUrl(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="https://…" /></label>
        </div>
        <label className="mt-3 block text-xs font-bold text-slate-600">App destination (optional)<select value={appDestination} onChange={event => setAppDestination(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"><option value="">No app destination</option><option value="home">Home</option><option value="menu">Menu</option><option value="cart">Cart</option><option value="orders">Orders</option><option value="profile">Profile</option></select></label>
        <div className="mt-5"><p className="mb-3 text-sm font-extrabold text-[#241735]">Audience</p><AudienceFields value={audience} onChange={setAudience} /></div>
        <div className="mt-4 flex flex-wrap items-center gap-3"><button type="button" disabled={busy} onClick={() => void previewAudience()} className="rounded-xl border border-[#d8c4d2] px-4 py-2.5 text-xs font-extrabold text-[#5b3e5c] disabled:opacity-50">Preview Audience</button>{audiencePreview ? <span className="text-xs font-semibold text-slate-600">{fmt(audiencePreview.audienceSize)} eligible accounts · {fmt(audiencePreview.activeDeviceCount)} active devices · {fmt(audiencePreview.uniqueRecipientCount)} unique FCM recipients · {fmt(audiencePreview.excludedCustomerCount)} customers / {fmt(audiencePreview.excludedDeviceCount)} devices excluded</span> : null}</div>
        {audiencePreview ? <div className="mt-3 rounded-xl bg-[#fbf4f8] p-3 text-xs text-slate-600"><p><strong>Selected outlet(s):</strong> {isManager ? "Assigned outlet" : campaignOutletNames.join(", ") || `${audiencePreview.selectedOutletIds.length} outlet(s)`}</p><p className="mt-1"><strong>Audience:</strong> {audienceOptions.find(([key]) => key === audience.type)?.[1] ?? audience.type}</p><p className="mt-1"><strong>Filters:</strong> {audienceFilterSummary}</p><p className="mt-1">Audience and active device counts are resolved server-side again immediately before sending.</p></div> : null}
        <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4"><p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Notification Preview</p><div className="mt-3 flex gap-3">{image?.imageUrl ? <img src={image.imageUrl} alt="Campaign visual" className="h-16 w-16 rounded-xl object-cover" /> : null}<div className="min-w-0"><p className="font-extrabold text-slate-900">{title || "Notification title"}</p><p className="mt-1 text-sm text-slate-600">{[body || "Your customer message will appear here.", ...(category === "coupon_announcement" ? [couponCode ? `Code: ${couponCode}` : "", discountInfo] : [])].filter(Boolean).join(" · ").slice(0, 240)}</p>{ctaLabel || category === "app_update" ? <p className="mt-2 text-xs font-extrabold text-[#cf1f68]">{category === "app_update" ? "Update App" : ctaLabel}</p> : null}</div></div></div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold text-slate-600">Schedule Once (India local time)<input type="datetime-local" value={scheduledAt} onChange={event => setScheduledAt(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label><div className="flex flex-wrap items-end gap-2"><button type="button" disabled={busy} onClick={() => void createCampaign("draft")} className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-extrabold text-slate-700 disabled:opacity-50">{editingCampaignId ? "Update Draft" : "Save Draft"}</button><button type="button" disabled={busy || !scheduledAt} onClick={() => void createCampaign("scheduled")} className="rounded-xl bg-[#4d315d] px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-50">Schedule Once</button><button type="button" disabled={busy} onClick={() => void createCampaign("send")} className="rounded-xl bg-[#cf1f68] px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-50">Send Now</button></div></div>
      </Panel>
      <Panel title="Campaign History" description="Recent campaign records visible within your authorized outlet scope.">
        <div className="space-y-3">{campaigns.map(item => <div key={item._id} className="rounded-xl border border-slate-200 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-extrabold text-slate-800">{item.title}</p><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-black uppercase text-slate-600">{item.status === "sent" ? "Accepted by FCM" : item.status === "partial" ? "Partially accepted / some failed" : item.status === "no_recipients" ? "No eligible FCM recipients" : item.status}</span></div><p className="mt-1 text-xs text-slate-500">{item.category.replaceAll("_", " ")} · {item.allOutlets ? "All Outlets" : item.outletIds?.map(outlet => outlet.name).join(", ")}</p><p className="mt-2 text-sm text-slate-700">{item.body}</p><p className="mt-2 text-[11px] text-slate-500">Scheduled: {formatDate(item.scheduledAt)} · Sent: {formatDate(item.sentAt)}</p><p className="mt-1 text-[11px] font-semibold text-slate-600">{fmt(item.acceptedByFcmCount ?? item.deliveredCount)} accepted by FCM · {fmt(item.queuedCount ?? 0)} queued · {fmt(item.submittedToFcmCount ?? 0)} submitted to FCM · {fmt(item.deviceDeliveredCount ?? 0)} device-delivered · {fmt(item.failedCount)} failed · {fmt(item.deviceCount)} devices</p>{["draft", "scheduled"].includes(item.status) ? <button type="button" disabled={busy} onClick={() => editCampaign(item)} className="mt-2 mr-4 text-xs font-extrabold text-[#4d315d]">Edit campaign</button> : null}{item.status === "scheduled" ? <button type="button" disabled={busy} onClick={() => void cancelCampaign(item._id)} className="mt-2 text-xs font-extrabold text-rose-600">Cancel scheduled campaign</button> : null}</div>)}{!campaigns.length ? <p className="text-sm text-slate-500">No campaigns in this outlet scope yet.</p> : null}</div>
      </Panel>
    </div> : null}

    {!loading && section === "automations" ? <div className="grid gap-5 xl:grid-cols-2">
      {([ ["shop_opening", "Shop Opening", shopForm, setShopForm], ["dinner", "Dinner Notification", dinnerForm, setDinnerForm] ] as const).map(([type, label, form, setter]) => <Panel key={type} title={label} description="Daily repeat · Asia/Kolkata · saved configuration only runs at its scheduled time.">
        <label className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 text-sm font-extrabold text-slate-800"><input type="checkbox" checked={form.enabled} onChange={event => setter((current: AutomationForm) => ({ ...current, enabled: event.target.checked }))} /> Enable daily automation</label>
        <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold text-slate-600">Daily time<input type="time" value={form.scheduleTime} onChange={event => setter((current: AutomationForm) => ({ ...current, scheduleTime: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label><p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">{type === "dinner" ? "Dinner must be strictly before 7:00 PM." : "Choose the regular time your outlet opens."}</p></div>
        <label className="mt-3 block text-xs font-bold text-slate-600">Title<input maxLength={80} value={form.title} onChange={event => setter((current: AutomationForm) => ({ ...current, title: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>
        <label className="mt-3 block text-xs font-bold text-slate-600">Message<textarea rows={3} maxLength={240} value={form.body} onChange={event => setter((current: AutomationForm) => ({ ...current, body: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>
        <div className="mt-4"><ImagePicker value={form.imageUrl ? { imageUrl: form.imageUrl, imageAssetKey: form.imageAssetKey } : undefined} onChange={uploaded => setter((current: AutomationForm) => ({ ...current, imageUrl: uploaded?.imageUrl ?? "", imageAssetKey: uploaded?.imageAssetKey ?? "" }))} /></div>
        <div className="mt-4"><AudienceFields value={form.audience} onChange={next => setter((current: AutomationForm) => ({ ...current, audience: next }))} /></div>
        <div className="mt-4 flex items-center justify-between gap-3"><p className="text-xs text-slate-500">Next run: {formatDate(automations.find(item => item.type === type)?.nextRunAt)}</p><button type="button" disabled={busy || loading || outletSettingsLoading || settingsOutletKey !== effectiveOutletId} onClick={() => void saveAutomation(type, form)} className="rounded-xl bg-[#4d315d] px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-50">Save {label}</button></div>
      </Panel>) }
    </div> : null}

    {!loading && section === "reviews" ? <div className="max-w-2xl"><Panel title="Automatic Review Reminders" description="Uses the server-side order completion timestamp. One reminder is created per qualifying completed Customer App order.">
      <label className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 text-sm font-extrabold text-slate-800"><input type="checkbox" checked={reviewForm.enabled} onChange={event => setReviewForm(current => ({ ...current, enabled: event.target.checked }))} /> Enable review reminders</label>
      <label className="mt-4 block text-xs font-bold text-slate-600">Notification title<input maxLength={80} value={reviewForm.title} onChange={event => setReviewForm(current => ({ ...current, title: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-3 text-sm" /></label>
      <label className="mt-3 block text-xs font-bold text-slate-600">Notification message<textarea maxLength={240} rows={3} value={reviewForm.body} onChange={event => setReviewForm(current => ({ ...current, body: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-3 text-sm" /></label>
      <label className="mt-4 block text-xs font-bold text-slate-600">Send after completed order<select value={reviewForm.delayMinutes} onChange={event => setReviewForm(current => ({ ...current, delayMinutes: Number(event.target.value) }))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-3 text-sm"><option value={30}>30 minutes</option><option value={45}>45 minutes</option><option value={60}>60 minutes</option></select></label>
      <div className="mt-4 rounded-xl border border-[#f0d6e2] bg-[#fff8fb] p-4"><p className="font-extrabold text-[#241735]">Write a Review</p><p className="mt-1 text-sm text-slate-600">CTA label remains fixed as “Write a Review”.</p><p className="mt-2 break-all text-xs text-slate-500">https://play.google.com/store/apps/details?id=com.pizzawithyaar&amp;showAllReviews=true</p></div>
      <button type="button" disabled={busy || loading || outletSettingsLoading || settingsOutletKey !== effectiveOutletId} onClick={() => void saveReview()} className="mt-5 rounded-xl bg-[#cf1f68] px-5 py-3 text-xs font-extrabold text-white disabled:opacity-50">Save Review Settings</button>
    </Panel></div> : null}

    {!loading && section === "history" ? <Panel title="Notification Delivery History"><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead className="border-b border-slate-200 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="py-3 pr-4">Message</th><th className="py-3 pr-4">Outlet</th><th className="py-3 pr-4">Type</th><th className="py-3 pr-4">Status</th><th className="py-3 pr-4">Recipients / Devices</th><th className="py-3">Sent</th></tr></thead><tbody>{history.map(item => <tr key={item._id} className="border-b border-slate-100"><td className="py-3 pr-4"><p className="font-extrabold text-slate-800">{item.title}</p><p className="mt-1 max-w-xs truncate text-slate-500">{item.body}</p></td><td className="py-3 pr-4">{item.scope === "all_outlets" ? "All Outlets" : item.outletId?.name ?? (item.scope === "specific_outlet" ? "Selected outlet scope" : "Outlet not attributed")}</td><td className="py-3 pr-4">{item.category.replaceAll("_", " ")}</td><td className="py-3 pr-4 font-bold">{(item.status === "sent" ? "Accepted by FCM" : item.status === "partial" ? "Partially accepted" : item.status === "failed" ? "Failed" : item.status === "no_recipients" ? "No eligible FCM recipients" : item.status)}</td><td className="py-3 pr-4">{fmt(item.recipientCount)} / {fmt(item.deviceCount)}<p className="mt-1 text-slate-500">{fmt(item.acceptedByFcmCount ?? item.deliveredCount)} accepted by FCM · {fmt(item.queuedCount ?? 0)} queued · {fmt(item.submittedToFcmCount ?? 0)} submitted to FCM · {fmt(item.deviceDeliveredCount ?? 0)} device-delivered · {fmt(item.failedCount)} failed</p></td><td className="py-3">{formatDate(item.sentAt)}</td></tr>)}</tbody></table>{!history.length ? <p className="py-6 text-sm text-slate-500">No notification history is available yet.</p> : null}</div></Panel> : null}

    {!loading && section === "templates" ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{templates.map(template => <div key={template.id} className="rounded-2xl border border-[#eadce7] bg-white p-5 shadow-sm"><p className="text-[10px] font-black uppercase tracking-widest text-[#cf1f68]">{template.category.replaceAll("_", " ")}</p><h2 className="mt-2 text-lg font-extrabold text-[#241735]">{template.title}</h2><p className="mt-2 text-sm text-slate-600">{template.body}</p><button type="button" onClick={() => { router.push(`/admin/notifications/campaigns?template=${template.id}`); }} className="mt-5 rounded-xl bg-[#4d315d] px-4 py-2.5 text-xs font-extrabold text-white">Use in Campaign Editor</button></div>)}</div> : null}
  </div>;
}
