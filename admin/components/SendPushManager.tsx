"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { useAdminOutlet } from "@/components/AdminOutletProvider";
import {
  confirmPushBannerUpload,
  createPushBannerUploadUrl,
  createPushDailySchedule,
  deletePushDailySchedule,
  getPushDailySchedules,
  previewManualPush,
  sendManualPush,
  setPushDailyScheduleEnabled,
  updatePushDailySchedule,
  type ManualPushInput,
  type ManualPushPreview,
  type ManualPushResult,
  type PushAudienceConfig,
  type PushAudienceType,
  type PushDailySchedule,
  type PushDailyScheduleInput,
  type PushTargetScope,
} from "@/lib/api";

type BannerState = {
  file: File | null;
  assetKey: string | null;
  imageUrl: string | null;
  previewUrl: string | null;
};

type FormState = {
  name: string;
  targetScope: PushTargetScope;
  outletId: string;
  audienceType: PushAudienceType;
  audienceDays: number;
  minimumSpend: number;
  sendTime: string;
  title: string;
  message: string;
  redirectUrl: string;
  enabled: boolean;
  banner: BannerState;
};

const emptyBanner = (): BannerState => ({
  file: null,
  assetKey: null,
  imageUrl: null,
  previewUrl: null,
});

const AUDIENCES: Array<{ value: PushAudienceType; label: string }> = [
  { value: "all_outlet_customers", label: "All Outlet Customers" },
  { value: "first_time_buyers", label: "First-time Buyers" },
  { value: "repeat_customers", label: "Repeat Customers" },
  { value: "frequent_customers", label: "Frequent Customers (3+ orders)" },
  { value: "high_value_customers", label: "High-value Customers" },
  { value: "recent_customers", label: "Recent Customers" },
  { value: "lapsed_customers", label: "Lapsed Customers" },
];

const newForm = (outletId: string): FormState => ({
  name: "",
  targetScope: "specific_outlet",
  outletId,
  audienceType: "all_outlet_customers",
  audienceDays: 7,
  minimumSpend: 1000,
  sendTime: "11:00",
  title: "",
  message: "",
  redirectUrl: "",
  enabled: true,
  banner: emptyBanner(),
});

const buildAudience = (form: FormState): PushAudienceConfig => {
  if (form.audienceType === "recent_customers" || form.audienceType === "lapsed_customers") {
    return { type: form.audienceType, days: form.audienceDays };
  }
  if (form.audienceType === "high_value_customers") {
    return { type: form.audienceType, minimumSpend: form.minimumSpend };
  }
  return { type: form.audienceType };
};

const compressToWebp = async (file: File): Promise<Blob> => {
  if (!/^(image\/png|image\/jpeg|image\/webp)$/.test(file.type)) {
    throw new Error("Choose a PNG, JPEG or WebP image.");
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error("Selected image must be 15 MB or smaller.");
  }
  if (typeof createImageBitmap !== "function") {
    throw new Error("This browser cannot process campaign images. Try a recent Chrome version.");
  }

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Unable to process the selected image.");
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const toBlob = (quality: number) => new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error("WebP image conversion failed."));
      else resolve(blob);
    }, "image/webp", quality);
  });

  let output: Blob | null = null;
  for (const quality of [0.88, 0.82, 0.76, 0.70, 0.64, 0.58, 0.52]) {
    output = await toBlob(quality);
    if (output.type !== "image/webp") {
      throw new Error("Browser did not produce a real WebP image.");
    }
    if (output.size <= 300 * 1024) break;
  }
  if (!output || output.size > 500 * 1024) {
    throw new Error("Compressed banner is still larger than 500 KB. Choose a smaller image.");
  }
  return output;
};

const uploadBanner = async (file: File): Promise<{ assetKey: string; imageUrl: string }> => {
  const webp = await compressToWebp(file);
  const signed = await createPushBannerUploadUrl();
  const uploadResponse = await fetch(signed.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "image/webp" },
    body: webp,
  });
  if (!uploadResponse.ok) {
    throw new Error(`Banner upload failed (${uploadResponse.status}).`);
  }
  const verified = await confirmPushBannerUpload(signed.assetKey);
  if (verified.contentType.toLowerCase() !== "image/webp" || verified.size <= 0 || verified.size > 500 * 1024) {
    throw new Error("Uploaded banner did not pass WebP validation.");
  }
  return { assetKey: verified.assetKey, imageUrl: verified.imageUrl };
};

const classInput = "w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-3 text-sm text-zinc-900 outline-none focus:border-pink-500";
const classLabel = "mb-1.5 block text-sm font-semibold text-zinc-700";

export default function SendPushManager() {
  const { isOwner, isManager, outlets, selectedOutletId, outletId, loading: outletLoading } = useAdminOutlet();
  const activeOutlets = useMemo(() => outlets.filter((outlet) => outlet.active), [outlets]);
  const defaultOutletId = isManager ? outletId ?? "" : selectedOutletId ?? activeOutlets[0]?._id ?? "";

  const [manual, setManual] = useState<FormState>(() => newForm(defaultOutletId));
  const [manualPreview, setManualPreview] = useState<ManualPushPreview | null>(null);
  const [manualPreviewSignature, setManualPreviewSignature] = useState<string | null>(null);
  const [manualResult, setManualResult] = useState<ManualPushResult | null>(null);
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);

  const [schedules, setSchedules] = useState<PushDailySchedule[]>([]);
  const [scheduleForm, setScheduleForm] = useState<FormState>(() => newForm(defaultOutletId));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);

  const targetOutlet = useCallback((form: FormState) => ({
    targetScope: isOwner ? form.targetScope : "specific_outlet" as PushTargetScope,
    ...(form.targetScope === "specific_outlet" || isManager ? { outletId: isManager ? outletId : form.outletId } : {}),
  }), [isManager, isOwner, outletId]);

  const currentManualPreviewSignature = JSON.stringify({
    target: targetOutlet(manual),
    audience: buildAudience(manual),
  });

  const toManualInput = (form: FormState, assetKey?: string | null): ManualPushInput => ({
    ...targetOutlet(form),
    audience: buildAudience(form),
    title: form.title.trim(),
    message: form.message.trim(),
    imageAssetKey: assetKey ?? form.banner.assetKey,
    redirectUrl: form.redirectUrl.trim() || null,
  });

  const loadSchedules = useCallback(async () => {
    setScheduleLoading(true);
    setScheduleError(null);
    try {
      const result = await getPushDailySchedules();
      setSchedules(result);
    } catch (error) {
      setScheduleError(error instanceof Error ? error.message : "Unable to load schedules.");
    } finally {
      setScheduleLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

  useEffect(() => {
    if (defaultOutletId && !manual.outletId && !isManager) {
      setManual((current) => ({ ...current, outletId: defaultOutletId }));
    }
    if (defaultOutletId && !scheduleForm.outletId && !isManager) {
      setScheduleForm((current) => ({ ...current, outletId: defaultOutletId }));
    }
  }, [defaultOutletId, isManager, manual.outletId, scheduleForm.outletId]);

  const handlePreview = async () => {
    setManualError(null);
    setManualResult(null);
    setManualPreview(null);
    try {
      if (manual.targetScope === "specific_outlet" && !(isManager ? outletId : manual.outletId)) {
        throw new Error("Select an outlet first.");
      }
      const result = await previewManualPush({ ...targetOutlet(manual), audience: buildAudience(manual) });
      setManualPreview(result);
      setManualPreviewSignature(currentManualPreviewSignature);
    } catch (error) {
      setManualError(error instanceof Error ? error.message : "Audience preview failed.");
    }
  };

  const handleManualSend = async () => {
    setManualError(null);
    setManualResult(null);
    if (!manualPreview || manualPreviewSignature !== currentManualPreviewSignature) {
      setManualError("The audience settings changed. Preview the audience again before sending.");
      return;
    }
    if (!manual.title.trim() || !manual.message.trim()) {
      setManualError("Notification title and message are required.");
      return;
    }
    const targetLabel = manual.targetScope === "all_outlets" ? "all active outlets" : activeOutlets.find((item) => item._id === (isManager ? outletId : manual.outletId))?.name ?? "selected outlet";
    if (!window.confirm(`Send this push to ${manualPreview.uniqueTokens} unique FCM devices across ${targetLabel}?`)) return;
    setManualBusy(true);
    try {
      let assetKey = manual.banner.assetKey;
      if (manual.banner.file) {
        const uploaded = await uploadBanner(manual.banner.file);
        assetKey = uploaded.assetKey;
        setManual((current) => ({ ...current, banner: { file: null, ...uploaded, previewUrl: uploaded.imageUrl } }));
      }
      const result = await sendManualPush(toManualInput(manual, assetKey));
      setManualResult(result);
      setManualPreview(null);
    } catch (error) {
      setManualError(error instanceof Error ? error.message : "Unable to send push notification.");
    } finally {
      setManualBusy(false);
    }
  };

  const scheduleInput = (form: FormState, assetKey?: string | null): PushDailyScheduleInput => ({
    ...targetOutlet(form),
    name: form.name.trim(),
    audience: buildAudience(form),
    sendTime: form.sendTime,
    title: form.title.trim(),
    message: form.message.trim(),
    imageAssetKey: assetKey ?? form.banner.assetKey,
    redirectUrl: form.redirectUrl.trim() || null,
    enabled: form.enabled,
  });

  const startEdit = (schedule: PushDailySchedule) => {
    setEditingId(schedule._id);
    setScheduleError(null);
    setScheduleNotice(null);
    setScheduleForm({
      name: schedule.name,
      targetScope: schedule.targetScope,
      outletId: schedule.outletId ?? defaultOutletId,
      audienceType: schedule.audience.type,
      audienceDays: schedule.audience.days ?? (schedule.audience.type === "lapsed_customers" ? 30 : 7),
      minimumSpend: schedule.audience.minimumSpend ?? 1000,
      sendTime: schedule.sendTime,
      title: schedule.title,
      message: schedule.message,
      redirectUrl: schedule.redirectUrl ?? "",
      enabled: schedule.enabled,
      banner: { file: null, assetKey: schedule.imageAssetKey, imageUrl: schedule.imageUrl, previewUrl: schedule.imageUrl },
    });
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
  };

  const resetScheduleForm = () => {
    setEditingId(null);
    setScheduleForm(newForm(defaultOutletId));
  };

  const saveSchedule = async () => {
    setScheduleError(null);
    setScheduleNotice(null);
    if (!scheduleForm.name.trim() || !scheduleForm.title.trim() || !scheduleForm.message.trim()) {
      setScheduleError("Schedule name, notification title and message are required.");
      return;
    }
    if (scheduleForm.targetScope === "specific_outlet" && !(isManager ? outletId : scheduleForm.outletId)) {
      setScheduleError("Select an outlet for this schedule.");
      return;
    }
    setScheduleBusy(true);
    try {
      let assetKey = scheduleForm.banner.assetKey;
      if (scheduleForm.banner.file) {
        const uploaded = await uploadBanner(scheduleForm.banner.file);
        assetKey = uploaded.assetKey;
      }
      const payload = scheduleInput(scheduleForm, assetKey);
      const saved = editingId
        ? await updatePushDailySchedule(editingId, payload)
        : await createPushDailySchedule(payload);
      setScheduleNotice(`${saved.name} ${editingId ? "updated" : "created"}.`);
      resetScheduleForm();
      await loadSchedules();
    } catch (error) {
      setScheduleError(error instanceof Error ? error.message : "Unable to save schedule.");
    } finally {
      setScheduleBusy(false);
    }
  };

  const toggleSchedule = async (schedule: PushDailySchedule) => {
    setScheduleError(null);
    try {
      await setPushDailyScheduleEnabled(schedule._id, !schedule.enabled);
      await loadSchedules();
    } catch (error) {
      setScheduleError(error instanceof Error ? error.message : "Unable to update schedule.");
    }
  };

  const removeSchedule = async (schedule: PushDailySchedule) => {
    if (!window.confirm(`Delete daily schedule “${schedule.name}”?`)) return;
    setScheduleError(null);
    try {
      await deletePushDailySchedule(schedule._id);
      if (editingId === schedule._id) resetScheduleForm();
      await loadSchedules();
    } catch (error) {
      setScheduleError(error instanceof Error ? error.message : "Unable to delete schedule.");
    }
  };

  const renderAudienceFields = (form: FormState, setForm: (value: FormState | ((current: FormState) => FormState)) => void, idPrefix: string) => (
    <>
      <div>
        <label className={classLabel} htmlFor={`${idPrefix}-audience`}>Audience</label>
        <select id={`${idPrefix}-audience`} className={classInput} value={form.audienceType} onChange={(event) => setForm({ ...form, audienceType: event.target.value as PushAudienceType })}>
          {AUDIENCES.map((audience) => <option key={audience.value} value={audience.value}>{audience.label}</option>)}
        </select>
      </div>
      {form.audienceType === "recent_customers" || form.audienceType === "lapsed_customers" ? (
        <div>
          <label className={classLabel} htmlFor={`${idPrefix}-days`}>{form.audienceType === "recent_customers" ? "Recent order window" : "Lapsed period"}</label>
          <select id={`${idPrefix}-days`} className={classInput} value={form.audienceDays} onChange={(event) => setForm({ ...form, audienceDays: Number(event.target.value) })}>
            {(form.audienceType === "recent_customers" ? [7, 15, 30] : [30, 60, 90]).map((days) => <option value={days} key={days}>{days} days</option>)}
          </select>
        </div>
      ) : null}
      {form.audienceType === "high_value_customers" ? (
        <div>
          <label className={classLabel} htmlFor={`${idPrefix}-spend`}>Minimum lifetime spend (₹)</label>
          <input id={`${idPrefix}-spend`} type="number" min={0} max={10000000} className={classInput} value={form.minimumSpend} onChange={(event) => setForm({ ...form, minimumSpend: Number(event.target.value) })} />
        </div>
      ) : null}
    </>
  );

  const renderTargetFields = (form: FormState, setForm: (value: FormState | ((current: FormState) => FormState)) => void, idPrefix: string) => (
    <>
      {isOwner ? (
        <div>
          <label className={classLabel} htmlFor={`${idPrefix}-scope`}>Outlet target</label>
          <select id={`${idPrefix}-scope`} className={classInput} value={form.targetScope} onChange={(event) => setForm({ ...form, targetScope: event.target.value as PushTargetScope })}>
            <option value="specific_outlet">Specific outlet</option>
            <option value="all_outlets">All Outlets</option>
          </select>
        </div>
      ) : null}
      {form.targetScope === "specific_outlet" ? (
        <div>
          <label className={classLabel} htmlFor={`${idPrefix}-outlet`}>Outlet</label>
          {isManager ? (
            <input className={`${classInput} bg-zinc-100`} readOnly value={outletId ?? "Assigned outlet"} />
          ) : (
            <select id={`${idPrefix}-outlet`} className={classInput} value={form.outletId} onChange={(event) => setForm({ ...form, outletId: event.target.value })}>
              <option value="">Select outlet</option>
              {activeOutlets.map((outlet) => <option key={outlet._id} value={outlet._id}>{outlet.code} — {outlet.name}</option>)}
            </select>
          )}
        </div>
      ) : null}
    </>
  );

  const renderBannerFields = (form: FormState, setForm: (value: FormState | ((current: FormState) => FormState)) => void, idPrefix: string) => (
    <div>
      <label className={classLabel} htmlFor={`${idPrefix}-banner`}>Optional WebP banner</label>
      <input id={`${idPrefix}-banner`} type="file" accept="image/png,image/jpeg,image/webp" disabled={manualBusy || scheduleBusy} className="block w-full text-sm text-zinc-600 file:mr-3 file:rounded-lg file:border-0 file:bg-pink-50 file:px-4 file:py-2.5 file:font-semibold file:text-pink-700" onChange={(event) => {
        const file = event.target.files?.[0] ?? null;
        if (!file) return;
        const previewUrl = URL.createObjectURL(file);
        setForm({ ...form, banner: { file, assetKey: null, imageUrl: null, previewUrl } });
        event.currentTarget.value = "";
      }} />
      {form.banner.previewUrl ? (
        <div className="mt-3 flex items-start gap-3">
          <img src={form.banner.previewUrl} alt="Push banner preview" className="h-24 w-36 rounded-lg border border-zinc-200 object-contain bg-zinc-50" />
          <button type="button" className="text-sm font-semibold text-red-600" onClick={() => setForm({ ...form, banner: emptyBanner() })}>Remove banner</button>
        </div>
      ) : <p className="mt-1 text-xs text-zinc-500">PNG, JPEG or WebP. It is resized and converted to actual WebP before upload.</p>}
    </div>
  );

  if (outletLoading) return <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-sm text-zinc-500">Loading outlet permissions…</div>;

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
        <div className="border-b border-zinc-100 px-6 py-5">
          <p className="text-xs font-bold uppercase tracking-wider text-pink-600">Manual notification</p>
          <h2 className="mt-1 text-xl font-bold text-zinc-900">Send Push</h2>
          <p className="mt-1 text-sm text-zinc-500">Send a one-time push to customers with qualifying orders at the selected outlet scope.</p>
        </div>
        <div className="grid gap-5 p-6 md:grid-cols-2">
          {renderTargetFields(manual, setManual, "manual")}
          {renderAudienceFields(manual, setManual, "manual")}
          <div>
            <label className={classLabel} htmlFor="manual-push-title">Notification title</label>
            <input id="manual-push-title" className={classInput} maxLength={80} value={manual.title} onChange={(event) => setManual({ ...manual, title: event.target.value })} placeholder="Your special offer is here!" />
          </div>
          <div>
            <label className={classLabel} htmlFor="manual-push-redirect">Optional HTTPS redirect URL</label>
            <input id="manual-push-redirect" className={classInput} type="url" value={manual.redirectUrl} onChange={(event) => setManual({ ...manual, redirectUrl: event.target.value })} placeholder="https://…" />
          </div>
          <div className="md:col-span-2">
            <label className={classLabel} htmlFor="manual-push-message">Notification message</label>
            <textarea id="manual-push-message" className={classInput} rows={3} maxLength={240} value={manual.message} onChange={(event) => setManual({ ...manual, message: event.target.value })} placeholder="Write your notification message…" />
            <p className="mt-1 text-right text-xs text-zinc-400">{manual.message.length}/240</p>
          </div>
          <div className="md:col-span-2">{renderBannerFields(manual, setManual, "manual")}</div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 bg-zinc-50 px-6 py-4">
          <button type="button" onClick={() => void handlePreview()} disabled={manualBusy} className="rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 disabled:opacity-50">Preview audience</button>
          <button type="button" onClick={() => void handleManualSend()} disabled={manualBusy || !manualPreview || manualPreviewSignature !== currentManualPreviewSignature} className="rounded-xl bg-pink-600 px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{manualBusy ? "Sending…" : "Confirm Send Push"}</button>
        </div>
        {manualPreview ? (
          <div className="grid gap-3 border-t border-zinc-100 p-6 sm:grid-cols-3">
            <Metric label="Eligible customers" value={manualPreview.eligibleCustomers} />
            <Metric label="Active FCM devices" value={manualPreview.activeDevices} />
            <Metric label="Unique FCM tokens" value={manualPreview.uniqueTokens} />
          </div>
        ) : null}
        {manualResult ? (
          <div className="grid gap-3 border-t border-zinc-100 bg-emerald-50/70 p-6 sm:grid-cols-4">
            <Metric label="Targeted" value={manualResult.targeted} />
            <Metric label="Accepted by FCM" value={manualResult.sent} />
            <Metric label="Failed" value={manualResult.failed} />
            <Metric label="Deactivated tokens" value={manualResult.deactivated} />
          </div>
        ) : null}
        {manualError ? <ErrorBox>{manualError}</ErrorBox> : null}
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
        <div className="border-b border-zinc-100 px-6 py-5">
          <p className="text-xs font-bold uppercase tracking-wider text-pink-600">Automatic delivery · Asia/Kolkata</p>
          <h2 className="mt-1 text-xl font-bold text-zinc-900">Daily Scheduled Push Notifications</h2>
          <p className="mt-1 text-sm text-zinc-500">Create independent schedules. Each enabled schedule runs daily at its saved time.</p>
        </div>
        <div className="space-y-3 p-6">
          {scheduleLoading ? <p className="text-sm text-zinc-500">Loading schedules…</p> : schedules.length === 0 ? <p className="rounded-xl border border-dashed border-zinc-300 p-5 text-sm text-zinc-500">No daily schedules yet.</p> : schedules.map((schedule) => {
            const outletName = schedule.targetScope === "all_outlets" ? "All Outlets" : activeOutlets.find((item) => item._id === schedule.outletId)?.name ?? "Selected outlet";
            return (
              <div key={schedule._id} className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-4 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-zinc-900">{schedule.name}</p>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${schedule.enabled ? "bg-emerald-100 text-emerald-700" : "bg-zinc-100 text-zinc-600"}`}>{schedule.enabled ? "Enabled" : "Disabled"}</span>
                  </div>
                  <p className="mt-1 text-sm text-zinc-500">{outletName} · {schedule.sendTime} IST · {schedule.audience.type.replaceAll("_", " ")}</p>
                  <p className="mt-1 truncate text-sm text-zinc-700">{schedule.title} — {schedule.message}</p>
                  <p className="mt-1 text-xs text-zinc-400">Next run: {new Date(schedule.nextRunAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST</p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button type="button" onClick={() => void toggleSchedule(schedule)} className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-semibold text-zinc-700">{schedule.enabled ? "Disable" : "Enable"}</button>
                  <button type="button" onClick={() => startEdit(schedule)} className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-semibold text-zinc-700">Edit</button>
                  <button type="button" onClick={() => void removeSchedule(schedule)} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600">Delete</button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="border-t border-zinc-100 px-6 py-5">
          <h3 className="text-lg font-bold text-zinc-900">{editingId ? "Edit daily schedule" : "Create daily schedule"}</h3>
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <div>
              <label className={classLabel} htmlFor="schedule-name">Schedule name</label>
              <input id="schedule-name" className={classInput} maxLength={80} value={scheduleForm.name} onChange={(event) => setScheduleForm({ ...scheduleForm, name: event.target.value })} placeholder="Morning Offer" />
            </div>
            <div>
              <label className={classLabel} htmlFor="schedule-time">Daily send time (India)</label>
              <input id="schedule-time" type="time" className={classInput} value={scheduleForm.sendTime} onChange={(event) => setScheduleForm({ ...scheduleForm, sendTime: event.target.value })} />
            </div>
            {renderTargetFields(scheduleForm, setScheduleForm, "schedule")}
            {renderAudienceFields(scheduleForm, setScheduleForm, "schedule")}
            <div>
              <label className={classLabel} htmlFor="schedule-title">Notification title</label>
              <input id="schedule-title" className={classInput} maxLength={80} value={scheduleForm.title} onChange={(event) => setScheduleForm({ ...scheduleForm, title: event.target.value })} placeholder="Good evening from Pizza With Yaar" />
            </div>
            <div>
              <label className={classLabel} htmlFor="schedule-redirect">Optional HTTPS redirect URL</label>
              <input id="schedule-redirect" type="url" className={classInput} value={scheduleForm.redirectUrl} onChange={(event) => setScheduleForm({ ...scheduleForm, redirectUrl: event.target.value })} placeholder="https://…" />
            </div>
            <div className="md:col-span-2">
              <label className={classLabel} htmlFor="schedule-message">Notification message</label>
              <textarea id="schedule-message" className={classInput} rows={3} maxLength={240} value={scheduleForm.message} onChange={(event) => setScheduleForm({ ...scheduleForm, message: event.target.value })} placeholder="Write the daily push message…" />
            </div>
            <div className="md:col-span-2">{renderBannerFields(scheduleForm, setScheduleForm, "schedule")}</div>
            <label className="flex items-center gap-3 text-sm font-semibold text-zinc-700">
              <input type="checkbox" checked={scheduleForm.enabled} onChange={(event) => setScheduleForm({ ...scheduleForm, enabled: event.target.checked })} className="h-4 w-4 accent-pink-600" />
              Enable this schedule after saving
            </label>
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-3">
            {editingId ? <button type="button" onClick={resetScheduleForm} disabled={scheduleBusy} className="rounded-xl border border-zinc-300 px-5 py-2.5 text-sm font-semibold text-zinc-700">Cancel edit</button> : null}
            <button type="button" onClick={() => void saveSchedule()} disabled={scheduleBusy || scheduleLoading} className="rounded-xl bg-pink-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{scheduleBusy ? "Saving…" : editingId ? "Save changes" : "Create schedule"}</button>
          </div>
        </div>
        {scheduleError ? <ErrorBox>{scheduleError}</ErrorBox> : null}
        {scheduleNotice ? <div className="border-t border-emerald-100 bg-emerald-50 px-6 py-3 text-sm font-medium text-emerald-800">{scheduleNotice}</div> : null}
      </section>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="rounded-xl border border-zinc-200 bg-white p-4"><p className="text-xs font-medium text-zinc-500">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums text-zinc-900">{value.toLocaleString("en-IN")}</p></div>;
}

function ErrorBox({ children }: { children: ReactNode }) {
  return <div className="border-t border-red-100 bg-red-50 px-6 py-3 text-sm text-red-700">{children}</div>;
}
