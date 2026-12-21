"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAdminOutlet } from "@/components/AdminOutletProvider";
import {
  createManualPushBannerUploadUrl,
  previewManualPushAudience,
  sendManualPush,
  verifyManualPushBanner,
  type ManualPushAudience,
  type ManualPushAudienceInput,
  type ManualPushAudiencePreview,
  type ManualPushResult,
} from "@/lib/api";

const AUDIENCE_OPTIONS: Array<{ value: ManualPushAudience; label: string; help: string }> = [
  { value: "all_outlet_customers", label: "All Outlet Customers", help: "Customers with at least one qualifying order at the selected outlet(s)." },
  { value: "first_time_buyers", label: "First-time Buyers", help: "Exactly one qualifying order at the selected outlet(s)." },
  { value: "repeat_customers", label: "Repeat Customers", help: "Two or more qualifying orders at the selected outlet(s)." },
  { value: "frequent_customers", label: "Frequent Customers", help: "Three or more qualifying orders at the selected outlet(s)." },
  { value: "high_value_customers", label: "High-value Customers", help: "At least ₹1,000 lifetime spend at the selected outlet(s)." },
  { value: "recent_customers", label: "Recent Customers", help: "Last qualifying order falls within the selected recent period." },
  { value: "lapsed_customers", label: "Lapsed Customers", help: "Has prior qualifying orders, but none within the selected lapsed period." },
];

const MAX_BANNER_BYTES = 500 * 1024;
const WEBP_QUALITIES = [0.88, 0.82, 0.76, 0.7, 0.64, 0.58, 0.52];

const loadImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Unable to read the selected image"));
    image.src = url;
  });

const canvasToWebp = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("WebP conversion is not available in this browser"));
          return;
        }
        if (blob.type !== "image/webp") {
          reject(new Error("This browser could not convert the banner to WebP"));
          return;
        }
        resolve(blob);
      },
      "image/webp",
      quality,
    );
  });

const compressToWebp = async (file: File): Promise<Blob> => {
  const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
  if (!allowedTypes.includes(file.type)) {
    throw new Error("Choose a PNG, JPEG or WebP image");
  }

  const sourceUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(sourceUrl);
    const longestEdge = Math.max(image.naturalWidth, image.naturalHeight);
    if (!longestEdge) throw new Error("The selected image has invalid dimensions");

    const scale = Math.min(1, 1200 / longestEdge);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));

    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image compression is unavailable");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    let output: Blob | null = null;
    for (const quality of WEBP_QUALITIES) {
      output = await canvasToWebp(canvas, quality);
      if (output.size <= 300 * 1024) break;
    }

    if (!output) throw new Error("Unable to compress the selected image");
    if (output.size > MAX_BANNER_BYTES) {
      throw new Error("The compressed banner is still larger than 500 KB. Choose a simpler image.");
    }
    return output;
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
};

export default function SendPushPage() {
  const { isOwner, outlets, selectedOutletId, loading: outletsLoading } = useAdminOutlet();
  const activeOutlets = useMemo(
    () => outlets.filter((outlet) => outlet.active),
    [outlets],
  );

  const [allOutlets, setAllOutlets] = useState(false);
  const [outletId, setOutletId] = useState("");
  const [audience, setAudience] = useState<ManualPushAudience>("all_outlet_customers");
  const [recentDays, setRecentDays] = useState<7 | 15 | 30>(7);
  const [lapsedDays, setLapsedDays] = useState<30 | 60 | 90>(30);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  const [bannerAssetKey, setBannerAssetKey] = useState<string | null>(null);
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState<string | null>(null);
  const [bannerSize, setBannerSize] = useState<number | null>(null);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const [preview, setPreview] = useState<{
    signature: string;
    data: ManualPushAudiencePreview;
  } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ManualPushResult | null>(null);

  useEffect(() => {
    if (!outletId && (selectedOutletId || activeOutlets[0]?._id)) {
      setOutletId(selectedOutletId ?? activeOutlets[0]._id);
    }
  }, [activeOutlets, outletId, selectedOutletId]);

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  const audienceInput = useMemo<ManualPushAudienceInput>(() => ({
    allOutlets,
    ...(!allOutlets ? { outletId } : {}),
    audience,
    ...(audience === "recent_customers" ? { recentDays } : {}),
    ...(audience === "lapsed_customers" ? { lapsedDays } : {}),
  }), [allOutlets, audience, lapsedDays, outletId, recentDays]);
  const previewSignature = JSON.stringify(audienceInput);
  const previewIsCurrent = preview?.signature === previewSignature;

  const clearPreview = () => {
    setPreview(null);
    setResult(null);
    setError(null);
  };

  const handlePreview = async () => {
    setError(null);
    setResult(null);
    if (!allOutlets && !outletId) {
      setError("Select an outlet before previewing the audience.");
      return;
    }

    try {
      setPreviewing(true);
      const data = await previewManualPushAudience(audienceInput);
      setPreview({ signature: previewSignature, data });
    } catch (previewError) {
      setPreview(null);
      setError(previewError instanceof Error ? previewError.message : "Failed to preview audience");
    } finally {
      setPreviewing(false);
    }
  };

  const handleBannerSelection = async (file?: File) => {
    if (!file) return;
    setError(null);
    setBannerAssetKey(null);
    setBannerSize(null);
    setBannerPreviewUrl(null);
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
    clearPreview();
    setUploadingBanner(true);

    try {
      const webpBlob = await compressToWebp(file);
      const upload = await createManualPushBannerUploadUrl();
      const uploadResponse = await fetch(upload.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "image/webp" },
        body: webpBlob,
      });
      if (!uploadResponse.ok) {
        throw new Error(`Banner upload failed (${uploadResponse.status})`);
      }

      const verified = await verifyManualPushBanner(upload.assetKey);
      const nextPreviewUrl = URL.createObjectURL(webpBlob);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = nextPreviewUrl;
      setBannerPreviewUrl(nextPreviewUrl);
      setBannerAssetKey(verified.assetKey);
      setBannerSize(verified.size);
      clearPreview();
    } catch (uploadError) {
      setBannerAssetKey(null);
      setBannerPreviewUrl(null);
      setBannerSize(null);
      setError(uploadError instanceof Error ? uploadError.message : "Failed to upload banner");
    } finally {
      setUploadingBanner(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const removeBanner = () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
    setBannerPreviewUrl(null);
    setBannerAssetKey(null);
    setBannerSize(null);
    clearPreview();
  };

  const handleSend = async () => {
    setError(null);
    if (!title.trim() || title.trim().length > 80) {
      setError("Enter a notification title of up to 80 characters.");
      return;
    }
    if (!body.trim() || body.trim().length > 240) {
      setError("Enter a notification message of up to 240 characters.");
      return;
    }
    if (!previewIsCurrent || !preview) {
      setError("Preview the current audience filters before sending.");
      return;
    }
    if (preview.data.uniqueFcmTokens === 0) {
      setError("No active customer FCM devices are available for this audience.");
      return;
    }

    const scopeLabel = allOutlets ? "All active outlets" : activeOutlets.find((item) => item._id === outletId)?.name ?? "Selected outlet";
    const confirmed = window.confirm(
      `Send this push to ${preview.data.eligibleCustomers} eligible customers and ${preview.data.uniqueFcmTokens} unique FCM devices?\n\nOutlet: ${scopeLabel}\n\nThis sends immediately and cannot be recalled.`,
    );
    if (!confirmed) return;

    try {
      setSending(true);
      const sent = await sendManualPush({
        ...audienceInput,
        title: title.trim(),
        body: body.trim(),
        ...(bannerAssetKey ? { bannerAssetKey } : {}),
      });
      setResult(sent);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Failed to send push notification");
    } finally {
      setSending(false);
    }
  };

  if (outletsLoading && !isOwner) {
    return <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-sm text-zinc-500">Loading Send Push…</div>;
  }

  if (!isOwner) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm font-semibold text-amber-900">
        Send Push is available to the Owner only.
      </div>
    );
  }

  const selectedAudience = AUDIENCE_OPTIONS.find((option) => option.value === audience);

  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <div>
        <p className="text-sm font-semibold text-pink-600">CUSTOMER COMMUNICATION</p>
        <h1 className="mt-1 text-3xl font-bold text-zinc-900">Send Push</h1>
        <p className="mt-2 max-w-3xl text-sm text-zinc-600">
          Send an independent notification to customers with qualifying Customer App orders at the selected outlet or outlets.
          Zero-order customers are never included.
        </p>
      </div>

      <section className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-zinc-900">1. Outlet and audience</h2>
          <p className="mt-1 text-sm text-zinc-500">Recipients are resolved from qualifying order history on the server.</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className={`flex cursor-pointer gap-3 rounded-xl border p-4 ${!allOutlets ? "border-pink-500 bg-pink-50" : "border-zinc-200"}`}>
            <input type="radio" checked={!allOutlets} onChange={() => { setAllOutlets(false); clearPreview(); }} />
            <span><span className="block text-sm font-semibold text-zinc-900">Specific Outlet</span><span className="mt-1 block text-xs text-zinc-500">Only customers who ordered at one selected outlet.</span></span>
          </label>
          <label className={`flex cursor-pointer gap-3 rounded-xl border p-4 ${allOutlets ? "border-pink-500 bg-pink-50" : "border-zinc-200"}`}>
            <input type="radio" checked={allOutlets} onChange={() => { setAllOutlets(true); clearPreview(); }} />
            <span><span className="block text-sm font-semibold text-zinc-900">All Outlets</span><span className="mt-1 block text-xs text-zinc-500">Deduplicated customers across all active outlets.</span></span>
          </label>
        </div>

        {!allOutlets ? (
          <div>
            <label htmlFor="manual-push-outlet" className="mb-2 block text-sm font-semibold text-zinc-700">Outlet</label>
            <select
              id="manual-push-outlet"
              value={outletId}
              onChange={(event) => { setOutletId(event.target.value); clearPreview(); }}
              disabled={outletsLoading || activeOutlets.length === 0 || previewing || sending}
              className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500 disabled:bg-zinc-100"
            >
              <option value="">Select outlet</option>
              {activeOutlets.map((outlet) => <option key={outlet._id} value={outlet._id}>{outlet.code} — {outlet.name}</option>)}
            </select>
          </div>
        ) : (
          <div className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900">
            All active outlets will be included. Customers with orders at multiple outlets will receive one notification only.
          </div>
        )}

        <div>
          <label htmlFor="manual-push-audience" className="mb-2 block text-sm font-semibold text-zinc-700">Audience</label>
          <select
            id="manual-push-audience"
            value={audience}
            onChange={(event) => { setAudience(event.target.value as ManualPushAudience); clearPreview(); }}
            disabled={previewing || sending}
            className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500 disabled:bg-zinc-100"
          >
            {AUDIENCE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <p className="mt-2 text-xs text-zinc-500">{selectedAudience?.help}</p>
        </div>

        {audience === "recent_customers" ? (
          <div>
            <label htmlFor="manual-push-recent-days" className="mb-2 block text-sm font-semibold text-zinc-700">Recent period</label>
            <select id="manual-push-recent-days" value={recentDays} onChange={(event) => { setRecentDays(Number(event.target.value) as 7 | 15 | 30); clearPreview(); }} className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm">
              <option value={7}>Last 7 days</option><option value={15}>Last 15 days</option><option value={30}>Last 30 days</option>
            </select>
          </div>
        ) : null}

        {audience === "lapsed_customers" ? (
          <div>
            <label htmlFor="manual-push-lapsed-days" className="mb-2 block text-sm font-semibold text-zinc-700">Lapsed period</label>
            <select id="manual-push-lapsed-days" value={lapsedDays} onChange={(event) => { setLapsedDays(Number(event.target.value) as 30 | 60 | 90); clearPreview(); }} className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm">
              <option value={30}>No order in the last 30 days</option><option value={60}>No order in the last 60 days</option><option value={90}>No order in the last 90 days</option>
            </select>
          </div>
        ) : null}
      </section>

      <section className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-zinc-900">2. Notification content</h2>
          <p className="mt-1 text-sm text-zinc-500">Each Send Push action is a new independent notification.</p>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between"><label htmlFor="manual-push-title" className="text-sm font-semibold text-zinc-700">Notification Title</label><span className="text-xs text-zinc-400">{title.length}/80</span></div>
          <input id="manual-push-title" value={title} onChange={(event) => { setTitle(event.target.value); setResult(null); }} maxLength={80} placeholder="A special offer for you!" disabled={sending} className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500" />
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between"><label htmlFor="manual-push-body" className="text-sm font-semibold text-zinc-700">Notification Message</label><span className="text-xs text-zinc-400">{body.length}/240</span></div>
          <textarea id="manual-push-body" value={body} onChange={(event) => { setBody(event.target.value); setResult(null); }} maxLength={240} rows={4} placeholder="Write your message for customers..." disabled={sending} className="w-full resize-y rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500" />
        </div>

        <div className="space-y-3">
          <div><p className="text-sm font-semibold text-zinc-700">Optional Banner</p><p className="mt-1 text-xs text-zinc-500">PNG, JPEG or WebP. Converted to WebP, resized to a 1200px longest edge and compressed before uploading.</p></div>
          <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void handleBannerSelection(event.target.files?.[0])} disabled={uploadingBanner || sending} className="block w-full text-sm text-zinc-600 file:mr-4 file:rounded-lg file:border-0 file:bg-pink-50 file:px-4 file:py-2 file:font-semibold file:text-pink-700 hover:file:bg-pink-100 disabled:opacity-50" />
          {uploadingBanner ? <p className="text-xs font-medium text-pink-700">Optimizing and uploading WebP banner…</p> : null}
          {bannerPreviewUrl ? (
            <div className="flex flex-wrap items-start gap-4 rounded-xl border border-zinc-200 p-3">
              <img src={bannerPreviewUrl} alt="Optimized push banner preview" className="h-28 w-44 rounded-lg border border-zinc-200 object-contain" />
              <div className="space-y-2"><p className="text-sm font-semibold text-zinc-800">WebP ready</p><p className="text-xs text-zinc-500">{bannerSize ? `${(bannerSize / 1024).toFixed(1)} KB` : "Optimized image"}</p><button type="button" onClick={removeBanner} disabled={sending} className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50">Remove banner</button></div>
            </div>
          ) : null}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div><h2 className="text-lg font-bold text-zinc-900">3. Audience preview</h2><p className="mt-1 text-sm text-zinc-500">Preview and dispatch use the same server-side order-qualified recipient resolver.</p></div>
        <button type="button" onClick={() => void handlePreview()} disabled={previewing || sending || uploadingBanner || (!allOutlets && !outletId)} className="rounded-xl border border-pink-600 px-5 py-3 text-sm font-bold text-pink-700 hover:bg-pink-50 disabled:cursor-not-allowed disabled:opacity-50">{previewing ? "Calculating audience…" : "Preview Audience"}</button>
        {previewIsCurrent && preview ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-zinc-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Eligible unique customers</p><p className="mt-2 text-2xl font-black text-zinc-900">{preview.data.eligibleCustomers.toLocaleString("en-IN")}</p></div>
            <div className="rounded-xl bg-zinc-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Active FCM devices</p><p className="mt-2 text-2xl font-black text-zinc-900">{preview.data.activeFcmDevices.toLocaleString("en-IN")}</p></div>
            <div className="rounded-xl bg-zinc-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Unique FCM tokens</p><p className="mt-2 text-2xl font-black text-zinc-900">{preview.data.uniqueFcmTokens.toLocaleString("en-IN")}</p></div>
            <div className="sm:col-span-3 rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">Scope: {preview.data.allOutlets ? "All Outlets" : "Specific Outlet"} · {preview.data.outlets.join(", ")}</div>
          </div>
        ) : <p className="text-sm text-zinc-500">Preview the audience to see unique customer, active device and deduplicated token counts.</p>}
      </section>

      {error ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}

      <section className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="text-lg font-bold text-zinc-900">4. Send notification</h2><p className="mt-1 text-sm text-zinc-500">Confirm the audience before the push is submitted to Firebase Cloud Messaging.</p></div>
        <button type="button" onClick={() => void handleSend()} disabled={sending || previewing || uploadingBanner || !previewIsCurrent || !preview || preview.data.uniqueFcmTokens === 0 || !title.trim() || !body.trim()} className="rounded-xl bg-pink-600 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-pink-700 disabled:cursor-not-allowed disabled:opacity-50">{sending ? "Sending Push…" : "Confirm & Send Push"}</button>
      </section>

      {result ? (
        <section role="status" className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-6">
          <div><h2 className="text-lg font-bold text-emerald-950">Push submission finished</h2><p className="mt-1 text-sm text-emerald-900">FCM acceptance confirms Firebase accepted the message; it does not prove device display.</p></div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-white p-4"><p className="text-xs text-zinc-500">Targeted unique tokens</p><p className="mt-1 text-2xl font-black text-zinc-900">{result.targeted.toLocaleString("en-IN")}</p></div>
            <div className="rounded-xl bg-white p-4"><p className="text-xs text-zinc-500">Accepted by FCM</p><p className="mt-1 text-2xl font-black text-emerald-700">{result.accepted.toLocaleString("en-IN")}</p></div>
            <div className="rounded-xl bg-white p-4"><p className="text-xs text-zinc-500">Failed</p><p className="mt-1 text-2xl font-black text-red-700">{result.failed.toLocaleString("en-IN")}</p></div>
            <div className="rounded-xl bg-white p-4"><p className="text-xs text-zinc-500">Invalid tokens deactivated</p><p className="mt-1 text-xl font-bold text-zinc-900">{result.deactivated.toLocaleString("en-IN")}</p></div>
            <div className="rounded-xl bg-white p-4"><p className="text-xs text-zinc-500">Eligible customers</p><p className="mt-1 text-xl font-bold text-zinc-900">{result.eligibleCustomers.toLocaleString("en-IN")}</p></div>
            <div className="rounded-xl bg-white p-4"><p className="text-xs text-zinc-500">Active FCM devices</p><p className="mt-1 text-xl font-bold text-zinc-900">{result.activeFcmDevices.toLocaleString("en-IN")}</p></div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
