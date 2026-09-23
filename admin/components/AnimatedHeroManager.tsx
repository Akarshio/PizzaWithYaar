"use client";

import {
  FormEvent,
  useEffect,
  useMemo,
  useState,
  useRef,
} from "react";
import {
  commitAnimatedHeroUpload,
  createAnimatedHero,
  createAnimatedHeroUpload,
  deleteAnimatedHero,
  getAnimatedHeroes,
  updateAnimatedHero,
  type AnimatedHero,
  type AnimatedHeroInput,
  type AnimatedHeroMediaType,
} from "../lib/animatedHeroApi";

const MEDIA_OPTIONS: Array<{
  type: AnimatedHeroMediaType;
  label: string;
  accept: string;
  maxBytes: number;
  contentType: string;
}> = [
  {
    type: "lottie-json",
    label: "Lottie JSON",
    accept: ".json,application/json",
    maxBytes: 5 * 1024 * 1024,
    contentType: "application/json",
  },
  {
    type: "dotlottie",
    label: ".lottie",
    accept: ".lottie",
    maxBytes: 10 * 1024 * 1024,
    contentType: "application/octet-stream",
  },
  {
    type: "gif",
    label: "GIF",
    accept: ".gif,image/gif",
    maxBytes: 8 * 1024 * 1024,
    contentType: "image/gif",
  },
  {
    type: "mp4",
    label: "MP4 video",
    accept: ".mp4,video/mp4",
    maxBytes: 25 * 1024 * 1024,
    contentType: "video/mp4",
  },
];

const emptyForm = (): AnimatedHeroInput => ({
  id: "",
  name: "",
  enabled: true,
  startsAt: "",
  endsAt: "",
  priority: 0,
});

const toLocalInput = (value?: string) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000)
    .toISOString()
    .slice(0, 16);
};

const formatWindow = (item: AnimatedHero) => {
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

  return `${starts} → ${ends}`;
};

const getSelectedMediaOption = (mediaType: AnimatedHeroMediaType) =>
  MEDIA_OPTIONS.find((item) => item.type === mediaType) ?? MEDIA_OPTIONS[0];

const inferMediaType = (file: File): AnimatedHeroMediaType => {
  const name = file.name.toLowerCase();
  if (name.endsWith(".json")) return "lottie-json";
  if (name.endsWith(".lottie")) return "dotlottie";
  if (name.endsWith(".gif")) return "gif";
  if (name.endsWith(".mp4")) return "mp4";
  throw new Error("Unsupported animated hero file. Use Lottie JSON, .lottie, GIF or MP4.");
};

export default function AnimatedHeroManager() {
  const [items, setItems] = useState<AnimatedHero[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<AnimatedHero | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<AnimatedHeroInput>(emptyForm());
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

const loadRequestRef = useRef(0);

const load = async () => {
  const requestId = ++loadRequestRef.current;

  try {
    setLoading(true);
    setError(null);

    const heroes = await getAnimatedHeroes();

    // Ignore stale results from an older request.
    if (requestId !== loadRequestRef.current) {
      return;
    }

    setItems(Array.isArray(heroes) ? heroes : []);
    setError(null);
  } catch (e) {
    // Ignore stale errors from an older request.
    if (requestId !== loadRequestRef.current) {
      return;
    }

    setError(
      e instanceof Error
        ? e.message
        : "Failed to load animated heroes",
    );
  } finally {
    if (requestId === loadRequestRef.current) {
      setLoading(false);
    }
  }
};

  useEffect(() => {
    void load();
  }, []);

  const liveHero = useMemo(
    () =>
      items
        .filter((item) => item.active)
        .sort((a, b) => Number(b.priority ?? 0) - Number(a.priority ?? 0))[0] ?? null,
    [items],
  );

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setMediaFile(null);
    setError(null);
    setNotice(null);
    setShowForm(true);
  };

  const openEdit = (item: AnimatedHero) => {
    setEditing(item);
    setForm({
      id: item.id,
      name: item.name,
      enabled: item.enabled,
      startsAt: toLocalInput(item.startsAt),
      endsAt: toLocalInput(item.endsAt),
      priority: Number(item.priority ?? 0),
    });
    setMediaFile(null);
    setError(null);
    setNotice(null);
    setShowForm(true);
  };

  const closeForm = () => {
    if (saving) return;
    setShowForm(false);
    setEditing(null);
    setMediaFile(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();

    try {
      setSaving(true);
      setError(null);
      setNotice(null);

      if (!form.id.trim()) throw new Error("Hero ID is required");
      if (!form.name.trim()) throw new Error("Hero name is required");

      const mediaType = mediaFile ? inferMediaType(mediaFile) : null;
      const mediaOption = mediaType ? getSelectedMediaOption(mediaType) : null;

      if (mediaFile && mediaOption && mediaFile.size > mediaOption.maxBytes) {
        throw new Error(
          `${mediaOption.label} must be ${Math.round(mediaOption.maxBytes / (1024 * 1024))} MB or smaller`,
        );
      }

      const payload: AnimatedHeroInput = {
        id: form.id.trim(),
        name: form.name.trim(),
        enabled: form.enabled !== false,
        startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : undefined,
        endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : undefined,
        priority: Number(form.priority ?? 0),
      };

      const saved = editing
        ? await updateAnimatedHero(editing.id, payload)
        : await createAnimatedHero(payload);

      let finalSaved = saved;

      if (mediaFile && mediaType && mediaOption) {
        const upload = await createAnimatedHeroUpload(
          saved.id,
          mediaType,
          mediaOption.contentType,
        );

        const putResponse = await fetch(upload.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": upload.contentType },
          body: mediaFile,
        });

        if (!putResponse.ok) {
          throw new Error(`Failed to upload the ${mediaOption.label} to R2`);
        }

        finalSaved = await commitAnimatedHeroUpload(
          saved.id,
          mediaType,
          upload.assetKey,
        );
      }

      setItems((current) => [
        finalSaved,
        ...current.filter((item) => item.id !== finalSaved.id),
      ]);

      setNotice(
        mediaFile
          ? `${mediaOption?.label ?? "Media"} uploaded and saved.`
          : "Animated hero settings saved.",
      );
      setShowForm(false);
      setEditing(null);
      setMediaFile(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save animated hero");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: AnimatedHero) => {
    if (!window.confirm(`Delete animated hero “${item.name}”?`)) return;

    try {
      setDeletingId(item.id);
      setError(null);
      setNotice(null);
      await deleteAnimatedHero(item.id);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      setNotice("Animated hero deleted.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete animated hero");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {notice ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
          {notice}
        </div>
      ) : null}

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {error}
        </div>
      ) : null}

      <div className="flex flex-col gap-4 rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-pink-600">
            ANIMATED HERO
          </p>
          <h2 className="mt-1 text-xl font-black text-zinc-900">
            Home hero animation
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-zinc-500">
            Upload Lottie, .lottie, GIF or MP4 media to R2 and schedule the hero independently from festival banners.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="rounded-2xl bg-[#cf1f68] px-5 py-3 text-sm font-black text-white shadow-[0_8px_24px_rgba(207,31,104,0.20)] transition hover:opacity-90"
        >
          + New animated hero
        </button>
      </div>

      {liveHero ? (
        <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-emerald-700">
            LIVE NOW
          </p>
          <h3 className="mt-1 text-lg font-black text-emerald-950">{liveHero.name}</h3>
          <p className="mt-1 text-sm text-emerald-800">
            {liveHero.id} · {liveHero.mediaType} · priority {liveHero.priority}
          </p>
        </div>
      ) : null}

      {showForm ? (
        <form onSubmit={submit} className="space-y-5 rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-black text-zinc-900">
                {editing ? "Edit animated hero" : "Create animated hero"}
              </h3>
              <p className="mt-1 text-sm text-zinc-500">
                Only this hero system is affected; festival banners remain separate.
              </p>
            </div>
            <button type="button" onClick={closeForm} className="text-sm font-bold text-zinc-500">
              Close
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-2">
              <span className="text-sm font-bold text-zinc-700">Hero ID</span>
              <input
                value={form.id}
                disabled={Boolean(editing)}
                onChange={(event) => setForm((value) => ({ ...value, id: event.target.value }))}
                className="w-full rounded-2xl border border-zinc-200 px-4 py-3 outline-none focus:border-pink-400"
                placeholder="home-hero-01"
              />
            </label>

            <label className="space-y-2">
              <span className="text-sm font-bold text-zinc-700">Name</span>
              <input
                value={form.name}
                onChange={(event) => setForm((value) => ({ ...value, name: event.target.value }))}
                className="w-full rounded-2xl border border-zinc-200 px-4 py-3 outline-none focus:border-pink-400"
                placeholder="Ganesh Chaturthi Hero"
              />
            </label>

            <label className="space-y-2">
              <span className="text-sm font-bold text-zinc-700">Starts</span>
              <input
                type="datetime-local"
                value={form.startsAt ?? ""}
                onChange={(event) => setForm((value) => ({ ...value, startsAt: event.target.value }))}
                className="w-full rounded-2xl border border-zinc-200 px-4 py-3 outline-none focus:border-pink-400"
              />
            </label>

            <label className="space-y-2">
              <span className="text-sm font-bold text-zinc-700">Ends</span>
              <input
                type="datetime-local"
                value={form.endsAt ?? ""}
                onChange={(event) => setForm((value) => ({ ...value, endsAt: event.target.value }))}
                className="w-full rounded-2xl border border-zinc-200 px-4 py-3 outline-none focus:border-pink-400"
              />
            </label>

            <label className="space-y-2">
              <span className="text-sm font-bold text-zinc-700">Priority</span>
              <input
                type="number"
                value={form.priority ?? 0}
                onChange={(event) => setForm((value) => ({ ...value, priority: Number(event.target.value) }))}
                className="w-full rounded-2xl border border-zinc-200 px-4 py-3 outline-none focus:border-pink-400"
              />
            </label>

            <label className="flex items-center gap-3 rounded-2xl border border-zinc-200 px-4 py-3">
              <input
                type="checkbox"
                checked={form.enabled !== false}
                onChange={(event) => setForm((value) => ({ ...value, enabled: event.target.checked }))}
              />
              <span className="text-sm font-bold text-zinc-700">Enabled</span>
            </label>
          </div>

          <label className="block space-y-2">
            <span className="text-sm font-bold text-zinc-700">Animation / media file</span>
            <input
              key={mediaFile?.name ?? "empty"}
              type="file"
              accept={MEDIA_OPTIONS.map((item) => item.accept).join(",")}
              onChange={(event) => setMediaFile(event.target.files?.[0] ?? null)}
              className="block w-full rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-5 text-sm"
            />
            <p className="text-xs text-zinc-500">
              Supported: Lottie JSON ≤ 5 MB, .lottie ≤ 10 MB, GIF ≤ 8 MB, MP4 ≤ 25 MB.
            </p>
            {mediaFile ? (
              <p className="text-xs font-semibold text-zinc-700">
                Selected: {mediaFile.name}
              </p>
            ) : null}
          </label>

          <div className="flex gap-3">
            <button
              type="submit"
              disabled={saving}
              className="rounded-2xl bg-[#cf1f68] px-5 py-3 text-sm font-black text-white disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save animated hero"}
            </button>
            <button
              type="button"
              onClick={closeForm}
              disabled={saving}
              className="rounded-2xl border border-zinc-200 px-5 py-3 text-sm font-black text-zinc-700 disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      <div className="rounded-3xl border border-zinc-200 bg-white shadow-sm">
        <div className="border-b border-zinc-100 px-5 py-4">
          <h3 className="font-black text-zinc-900">Configured heroes</h3>
        </div>

        {loading ? (
          <div className="px-5 py-8 text-sm text-zinc-500">Loading...</div>
        ) : items.length === 0 ? (
          <div className="px-5 py-8 text-sm text-zinc-500">No animated heroes configured.</div>
        ) : (
          <div className="divide-y divide-zinc-100">
            {items.map((item) => (
              <div key={item.id} className="flex flex-col gap-4 px-5 py-5 md:flex-row md:items-center md:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-black text-zinc-900">{item.name}</h4>
                    <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-bold text-zinc-700">
                      {item.mediaType}
                    </span>
                    {item.active ? (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                        LIVE
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-zinc-500">
                    {item.id} · priority {item.priority} · {formatWindow(item)}
                  </p>
                  {item.mediaUrl ? (
                    <a
                      href={item.mediaUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-block max-w-full truncate text-xs font-semibold text-pink-600 hover:underline"
                    >
                      Open current media
                    </a>
                  ) : null}
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    className="rounded-xl border border-zinc-200 px-3 py-2 text-xs font-black text-zinc-700"
                  >
                    Edit / Replace
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(item)}
                    disabled={deletingId === item.id}
                    className="rounded-xl border border-red-200 px-3 py-2 text-xs font-black text-red-600 disabled:opacity-50"
                  >
                    {deletingId === item.id ? "Deleting..." : "Delete"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
