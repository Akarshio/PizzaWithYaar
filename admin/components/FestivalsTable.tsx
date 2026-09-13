"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  createFestivalCampaign,
  deleteFestivalCampaign,
  getFestivalCampaigns,
  updateFestivalCampaign,
  createFestivalBannerUpload,
  commitFestivalBannerUpload,
  type FestivalCampaign,
  type FestivalCampaignInput,
} from "../lib/api";

const emptyForm = (): FestivalCampaignInput => ({
  id: "",
  name: "",
  enabled: true,
  assetBase: "",
  imageUrl: "",
  title: "",
  subtitle: "",
  ctaText: "Order now",
  startsAt: "",
  endsAt: "",
  priority: 0,
});

const toLocalInput = (value?: string) => {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const offset = date.getTimezoneOffset();
  const local = new Date(date.getTime() - offset * 60000);

  return local.toISOString().slice(0, 16);
};

const formatWindow = (item: FestivalCampaign) => {
  const starts = item.startsAt
    ? new Date(item.startsAt).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Any time";

  const ends = item.endsAt
    ? new Date(item.endsAt).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "No end";

  return {
    starts,
    ends,
  };
};

const isLiveCampaign = (item: FestivalCampaign) => {
  if (!item.enabled) return false;

  const now = Date.now();

  const starts = item.startsAt
    ? new Date(item.startsAt).getTime()
    : Number.NEGATIVE_INFINITY;

  const ends = item.endsAt
    ? new Date(item.endsAt).getTime()
    : Number.POSITIVE_INFINITY;

  return now >= starts && now <= ends;
};

export default function FestivalsTable() {
  const [items, setItems] = useState<FestivalCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<FestivalCampaign | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [form, setForm] =
    useState<FestivalCampaignInput>(emptyForm());

  const [bannerFile, setBannerFile] =
    useState<File | null>(null);

  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      setLoading(true);
      setError(null);

      const campaigns = await getFestivalCampaigns();

      setItems(Array.isArray(campaigns) ? campaigns : []);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Failed to load festivals",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const liveCampaign = useMemo(() => {
    const live = items
      .filter(isLiveCampaign)
      .sort(
        (a, b) =>
          Number(b.priority ?? 0) -
          Number(a.priority ?? 0),
      );

    return live[0] ?? null;
  }, [items]);

  const filtered = useMemo(() => {
    const normalized = search.trim().toLowerCase();

    const sorted = [...items].sort(
      (a, b) =>
        Number(b.priority ?? 0) -
        Number(a.priority ?? 0),
    );

    if (!normalized) {
      return sorted;
    }

    return sorted.filter((item) => {
      return (
        item.name.toLowerCase().includes(normalized) ||
        item.id.toLowerCase().includes(normalized) ||
        item.assetBase.toLowerCase().includes(normalized)
      );
    });
  }, [items, search]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setBannerFile(null);
    setError(null);
    setShowForm(true);
  };

  const openEdit = (item: FestivalCampaign) => {
    setEditing(item);

    setForm({
      id: item.id,
      name: item.name,
      enabled: item.enabled ?? false,
      assetBase: item.assetBase,
      imageUrl: item.imageUrl ?? "",
      title: item.title ?? "",
      subtitle: item.subtitle ?? "",
      ctaText: item.ctaText ?? "",
      startsAt: toLocalInput(item.startsAt),
      endsAt: toLocalInput(item.endsAt),
      priority: Number(item.priority ?? 0),
    });

    setBannerFile(null);
    setError(null);
    setShowForm(true);
  };

  const closeForm = () => {
    if (saving) return;

    setShowForm(false);
    setEditing(null);
    setBannerFile(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();

    try {
      setSaving(true);
      setError(null);

      const payload: FestivalCampaignInput = {
        id: form.id.trim(),
        name: form.name.trim(),
        enabled: form.enabled !== false,
        assetBase: form.assetBase.trim(),
        imageUrl: form.imageUrl?.trim() || undefined,
        title: form.title?.trim() || undefined,
        subtitle: form.subtitle?.trim() || undefined,
        ctaText: form.ctaText?.trim() || undefined,
        startsAt: form.startsAt
          ? new Date(form.startsAt).toISOString()
          : undefined,
        endsAt: form.endsAt
          ? new Date(form.endsAt).toISOString()
          : undefined,
        priority: Number(form.priority ?? 0),
      };

      const saved = editing
        ? await updateFestivalCampaign(editing.id, payload)
        : await createFestivalCampaign(payload);

      let finalSaved = saved;

      if (bannerFile) {
        if (!bannerFile.type.startsWith("image/")) {
          throw new Error("Please select an image file");
        }

        const upload = await createFestivalBannerUpload(
          saved.id,
          bannerFile.type,
        );

        const putResponse = await fetch(
          upload.uploadUrl,
          {
            method: "PUT",
            headers: {
              "Content-Type": upload.contentType,
            },
            body: bannerFile,
          },
        );

        if (!putResponse.ok) {
          throw new Error(
            `Banner upload failed (${putResponse.status})`,
          );
        }

        finalSaved =
          await commitFestivalBannerUpload(
            saved.id,
            upload.assetKey,
          );
      }

      setItems((current) => {
        const exists = current.some(
          (item) => item.id === finalSaved.id,
        );

        if (exists) {
          return current.map((item) =>
            item.id === finalSaved.id
              ? finalSaved
              : item,
          );
        }

        return [finalSaved, ...current];
      });

      setShowForm(false);
      setEditing(null);
      setBannerFile(null);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Failed to save festival",
      );
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (item: FestivalCampaign) => {
    try {
      setError(null);

      const saved = await updateFestivalCampaign(
        item.id,
        {
          enabled: !item.enabled,
        },
      );

      setItems((current) =>
        current.map((row) =>
          row.id === saved.id ? saved : row,
        ),
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Failed to update festival",
      );
    }
  };

  const remove = async (item: FestivalCampaign) => {
    const confirmed = window.confirm(
      `Delete ${item.name}? This removes the campaign from Admin configuration.`,
    );

    if (!confirmed) {
      return;
    }

    try {
      setError(null);

      await deleteFestivalCampaign(item.id);

      setItems((current) =>
        current.filter((row) => row.id !== item.id),
      );

      if (editing?.id === item.id) {
        closeForm();
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Failed to delete festival",
      );
    }
  };

  return (
    <section className="space-y-6 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
        <div>
          <div className="text-sm font-semibold uppercase tracking-[0.18em] text-pink-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
            Content
          </div>

          <h1 className="mt-1 text-3xl font-bold tracking-tight text-zinc-950 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
            Festivals
          </h1>

          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
            Manage seasonal campaigns, schedule visibility and
            replace customer-facing festival banners without rebuilding
            the app.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center rounded-xl bg-pink-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-pink-700 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
        >
          + Create Festival
        </button>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
          {error}
        </div>
      ) : null}

      {liveCampaign ? (
        <div className="overflow-hidden rounded-3xl border border-pink-200 bg-gradient-to-br from-pink-50 via-white to-rose-50 shadow-sm !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
          <div className="grid gap-0 lg:grid-cols-[1.25fr_1fr] !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
            <div className="p-7 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
              <div className="inline-flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-700 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                <span className="h-2 w-2 rounded-full bg-emerald-500 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100" />
                LIVE NOW
              </div>

              <h2 className="mt-5 text-3xl font-bold text-zinc-950 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                {liveCampaign.name}
              </h2>

              <p className="mt-2 text-sm font-medium text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                {liveCampaign.subtitle ||
                  liveCampaign.title ||
                  "Active festival campaign"}
              </p>

              <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                <div className="rounded-2xl bg-white px-4 py-3 shadow-sm !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    ID
                  </div>
                  <div className="mt-1 font-semibold text-zinc-900 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    {liveCampaign.id}
                  </div>
                </div>

                <div className="rounded-2xl bg-white px-4 py-3 shadow-sm !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    Priority
                  </div>
                  <div className="mt-1 font-semibold text-zinc-900 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    {liveCampaign.priority ?? 0}
                  </div>
                </div>

                <div className="rounded-2xl bg-white px-4 py-3 shadow-sm !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    Banner
                  </div>
                  <div className="mt-1 font-semibold text-emerald-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    {liveCampaign.imageUrl
                      ? "Uploaded"
                      : "Missing"}
                  </div>
                </div>

                <div className="rounded-2xl bg-white px-4 py-3 shadow-sm !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    R2 Base
                  </div>
                  <div className="mt-1 truncate font-semibold text-zinc-900 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    {liveCampaign.assetBase}
                  </div>
                </div>
              </div>

              <div className="mt-6 rounded-2xl bg-white px-4 py-3 shadow-sm !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  Campaign window
                </div>

                <div className="mt-1 text-sm font-semibold text-zinc-900 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  {formatWindow(liveCampaign).starts}
                </div>

                <div className="text-sm font-medium text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  until {formatWindow(liveCampaign).ends}
                </div>
              </div>

              <button
                type="button"
                onClick={() => openEdit(liveCampaign)}
                className="mt-6 rounded-xl bg-zinc-950 px-5 py-3 text-sm font-bold text-white hover:bg-zinc-800 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
              >
                Edit Live Festival
              </button>
            </div>

            <div className="min-h-[280px] bg-slate-100 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
              {liveCampaign.imageUrl ? (
                <img
                  src={liveCampaign.imageUrl}
                  alt={liveCampaign.name}
                  className="h-full min-h-[280px] w-full object-cover !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                />
              ) : (
                <div className="flex h-full min-h-[280px] items-center justify-center p-8 text-center !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <div>
                    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white text-2xl shadow-sm !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                      🖼️
                    </div>
                    <div className="mt-4 font-bold text-zinc-900 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                      No banner uploaded
                    </div>
                    <div className="mt-1 text-sm font-medium text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                      Edit this festival and upload its R2 banner.
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-3xl border border-2 border-dashed border-slate-300 bg-slate-50/70 bg-white p-8 text-center !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-xl !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
            🎉
          </div>

          <h2 className="mt-4 text-lg font-bold text-zinc-900 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
            No festival is live right now
          </h2>

          <p className="mx-auto mt-2 max-w-md text-sm font-medium text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
            Enable a campaign and set its time window when you are ready
            to publish a customer-facing banner.
          </p>
        </div>
      )}

      <div className="rounded-3xl border border-slate-200 bg-white shadow-sm !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
        <div className="border-b border-slate-200 p-6 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
            <div>
              <h2 className="text-2xl font-black tracking-tight text-zinc-950 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                All Festivals
              </h2>

              <p className="mt-1 text-sm font-medium text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                {items.length} campaigns configured
              </p>
            </div>

            <input
              value={search}
              onChange={(event) =>
                setSearch(event.target.value)
              }
              placeholder="Search by festival, ID or R2 asset..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm outline-none transition focus:border-pink-500 focus:bg-white md:w-[330px] !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
            />
          </div>
        </div>

        <div className="p-6 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
          {loading ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
              {[1, 2, 3, 4, 5, 6].map((index) => (
                <div
                  key={`festival-loading-${index}`}
                  className="h-48 animate-pulse rounded-2xl bg-slate-100 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl bg-slate-50 p-10 text-center !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
              <div className="font-semibold text-zinc-900 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                No festivals found
              </div>

              <div className="mt-1 text-sm font-medium text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                Try another search or create a new festival.
              </div>
            </div>
          ) : (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
              {filtered.map((item) => {
                const live = liveCampaign?.id === item.id;
                const window = formatWindow(item);

                return (
                  <article
                    key={`festival-${item.id}`}
                    className={`overflow-hidden rounded-2xl border bg-white transition ${ live ? "border-emerald-300 shadow-md" : "border-slate-200 shadow-sm hover:shadow-md" } !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100`}
                  >
                    <div className="relative aspect-[16/8] bg-slate-100 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          className="h-full w-full object-cover !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-sm font-semibold text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                          No banner
                        </div>
                      )}

                      <div className="absolute left-3 top-3 flex gap-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                        {live ? (
                          <span className="rounded-full bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-white shadow !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                            LIVE
                          </span>
                        ) : null}

                        <span className="rounded-full bg-white/95 px-3 py-1.5 text-[11px] font-bold text-zinc-700 shadow !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                          Priority {item.priority ?? 0}
                        </span>
                      </div>
                    </div>

                    <div className="p-5 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                      <div className="flex items-start justify-between gap-3 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                        <div className="min-w-0 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                          <h3 className="truncate text-lg font-bold text-zinc-950 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                            {item.name}
                          </h3>

                          <div className="mt-1 text-xs font-medium text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                            ID: {item.id}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggle(item)}
                          className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold ${ item.enabled ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600" } !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100`}
                        >
                          {item.enabled
                            ? "Enabled"
                            : "Disabled"}
                        </button>
                      </div>

                      <div className="mt-4 rounded-xl bg-slate-50 px-4 py-3 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                          Schedule
                        </div>

                        <div className="mt-1 text-sm font-semibold text-zinc-800 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                          {window.starts}
                        </div>

                        <div className="text-xs text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                          until {window.ends}
                        </div>
                      </div>

                      <div className="mt-4 flex items-center justify-between !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                        <span
                          className={`text-xs font-bold ${ item.imageUrl ? "text-emerald-600" : "text-amber-600" } !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100`}
                        >
                          {item.imageUrl
                            ? "✓ Banner ready"
                            : "⚠ Banner missing"}
                        </span>

                        <div className="flex gap-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            className="rounded-2xl border border-slate-200 bg-white shadow-sm px-3 py-2 text-xs font-bold text-zinc-700 hover:bg-slate-50 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => remove(item)}
                            className="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {showForm ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-6 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
            <div className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-6 py-5 backdrop-blur !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
              <div className="flex items-start justify-between gap-4 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                <div>
                  <div className="text-xs font-bold uppercase tracking-[0.16em] text-pink-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    {editing
                      ? "Edit Campaign"
                      : "New Campaign"}
                  </div>

                  <h2 className="mt-1 text-2xl font-bold text-zinc-950 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    {editing
                      ? editing.name
                      : "Create festival"}
                  </h2>

                  <p className="mt-1 text-sm font-medium text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    Configure timing, content and customer banner.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={closeForm}
                  className="rounded-2xl border border-slate-200 bg-white shadow-sm px-3 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                >
                  Close
                </button>
              </div>
            </div>

            <form onSubmit={submit} className="p-6 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
              <div className="grid gap-6 md:grid-cols-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                <div className="md:col-span-2 rounded-2xl border border-slate-200 bg-slate-50 p-5 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <div className="flex items-center justify-between gap-4 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    <div>
                      <div className="text-sm font-bold text-zinc-900 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                        Campaign identity
                      </div>
                      <div className="mt-1 text-xs text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                        The ID stays stable and is used for this
                        festival's R2 assets.
                      </div>
                    </div>

                    <span className="rounded-full bg-white px-3 py-1.5 text-xs font-bold text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                      {editing
                        ? `Editing ${editing.id}`
                        : "New"}
                    </span>
                  </div>
                </div>

                <label className="space-y-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    Festival ID
                  </span>

                  <input
                    disabled={!!editing}
                    value={form.id}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        id: event.target.value,
                      })
                    }
                    placeholder="diwali"
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-pink-500 disabled:bg-slate-100 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                  />
                </label>

                <label className="space-y-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    Festival name
                  </span>

                  <input
                    value={form.name}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        name: event.target.value,
                      })
                    }
                    placeholder="Diwali"
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-pink-500 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                  />
                </label>

                <label className="space-y-2 md:col-span-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    R2 asset base
                  </span>

                  <input
                    value={form.assetBase}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        assetBase: event.target.value,
                      })
                    }
                    placeholder="diwali"
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-pink-500 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                  />

                  <span className="block text-xs text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    Logical R2 folder/base for this festival.
                  </span>
                </label>

                <div className="rounded-2xl border border-pink-100 bg-pink-50 p-5 md:col-span-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <div className="flex items-start justify-between gap-4 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    <div>
                      <div className="font-bold text-zinc-900 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                        Festival banner
                      </div>

                      <p className="mt-1 text-xs leading-5 text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                        Select a new image to upload it directly to
                        R2. Existing assets stay untouched.
                      </p>
                    </div>

                    {form.imageUrl ? (
                      <a
                        href={form.imageUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-bold text-pink-600 hover:text-pink-700 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                      >
                        Open current
                      </a>
                    ) : null}
                  </div>

                  {form.imageUrl ? (
                    <div className="mt-4 overflow-hidden rounded-2xl border border-white bg-white !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                      <img
                        src={form.imageUrl}
                        alt="Current festival banner"
                        className="max-h-60 w-full object-cover !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                      />
                    </div>
                  ) : (
                    <div className="mt-4 rounded-2xl border border-dashed border-pink-200 bg-white px-5 py-8 text-center text-sm font-semibold text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                      No banner uploaded yet
                    </div>
                  )}

                  <label className="mt-4 block cursor-pointer rounded-xl border border-slate-300 bg-white px-4 py-3 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    <div className="text-xs font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                      Replace banner
                    </div>

                    <input
                      type="file"
                      accept="image/webp,image/png,image/jpeg"
                      onChange={(event) =>
                        setBannerFile(
                          event.target.files?.[0] ?? null,
                        )
                      }
                      className="mt-2 block w-full text-sm !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                    />

                    {bannerFile ? (
                      <div className="mt-2 text-xs font-bold text-emerald-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                        Selected: {bannerFile.name}
                      </div>
                    ) : null}
                  </label>
                </div>

                <label className="space-y-2 md:col-span-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    Customer-facing title
                  </span>

                  <input
                    value={form.title ?? ""}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        title: event.target.value,
                      })
                    }
                    placeholder="Light up Diwali with your Yaar"
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-pink-500 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                  />
                </label>

                <label className="space-y-2 md:col-span-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    Subtitle
                  </span>

                  <textarea
                    value={form.subtitle ?? ""}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        subtitle: event.target.value,
                      })
                    }
                    rows={3}
                    placeholder="Celebrate the brightest moments together."
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-pink-500 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                  />
                </label>

                <label className="space-y-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    CTA
                  </span>

                  <input
                    value={form.ctaText ?? ""}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        ctaText: event.target.value,
                      })
                    }
                    placeholder="Order now"
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-pink-500 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                  />
                </label>

                <label className="space-y-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    Priority
                  </span>

                  <input
                    type="number"
                    value={form.priority ?? 0}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        priority: Number(event.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-pink-500 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                  />

                  <span className="block text-xs text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    Higher priority wins if active windows overlap.
                  </span>
                </label>

                <label className="space-y-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    Starts
                  </span>

                  <input
                    type="datetime-local"
                    value={form.startsAt ?? ""}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        startsAt: event.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-pink-500 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                  />
                </label>

                <label className="space-y-2 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                    Ends
                  </span>

                  <input
                    type="datetime-local"
                    value={form.endsAt ?? ""}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        endsAt: event.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-pink-500 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                  />
                </label>

                <label className="md:col-span-2 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white shadow-sm bg-slate-50 px-4 py-4 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                  <input
                    type="checkbox"
                    checked={form.enabled ?? false}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        enabled: event.target.checked,
                      })
                    }
                    className="h-4 w-4 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                  />

                  <div>
                    <div className="text-sm font-bold text-zinc-900 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                      Enable this festival
                    </div>

                    <div className="text-xs text-slate-600 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                      The schedule still controls whether it is
                      currently live.
                    </div>
                  </div>
                </label>
              </div>

              <div className="mt-8 flex flex-col-reverse gap-3 border-t border-slate-200 pt-6 sm:flex-row sm:justify-end !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100">
                <button
                  type="button"
                  onClick={closeForm}
                  disabled={saving}
                  className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-bold text-zinc-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-pink-600 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-pink-700 disabled:cursor-not-allowed disabled:opacity-60 !text-slate-950 !bg-white placeholder:!text-slate-400 !border-slate-300 focus:!border-pink-500 focus:!ring-pink-100"
                >
                  {saving
                    ? bannerFile
                      ? "Saving & uploading..."
                      : "Saving..."
                    : editing
                      ? "Save Changes"
                      : "Create Festival"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  );
}



