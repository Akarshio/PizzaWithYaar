"use client";

import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  createOutletCodRestriction,
  deactivateOutletCodRestriction,
  getOutletCodRestrictions,
  updateOutletCodRestriction,
  type OutletCodRestrictionInput,
  type OutletCodRestrictionRecord,
} from "@/lib/api";
import { useAdminOutlet } from "@/components/AdminOutletProvider";

const TIME_ZONE = "Asia/Kolkata";

const toIndiaDateTimeInput = (value: string | Date): string => {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
};

const fromIndiaDateTimeInput = (value: string): string => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new Error("Enter a valid start and end date/time.");
  }
  const parsed = new Date(`${value}:00+05:30`);
  if (!Number.isFinite(parsed.getTime())) {
    throw new Error("Enter a valid start and end date/time.");
  }
  return parsed.toISOString();
};

const formatIndiaDateTime = (value: string) => {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
};

const initialStart = () => toIndiaDateTimeInput(new Date());
const initialEnd = () => toIndiaDateTimeInput(new Date(Date.now() + 2 * 60 * 60 * 1000));

const statusLabel: Record<OutletCodRestrictionRecord["status"], string> = {
  scheduled: "Scheduled",
  active: "Active",
  expired: "Expired",
  manually_deactivated: "Manually deactivated",
};

const statusClass: Record<OutletCodRestrictionRecord["status"], string> = {
  scheduled: "bg-blue-100 text-blue-800",
  active: "bg-rose-100 text-rose-800",
  expired: "bg-zinc-100 text-zinc-700",
  manually_deactivated: "bg-amber-100 text-amber-800",
};

export default function OutletCodControl() {
  const { outlets, selectedOutletId, loading: outletsLoading, isOwner } = useAdminOutlet();
  const [outletId, setOutletId] = useState("");
  const [records, setRecords] = useState<OutletCodRestrictionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [startAt, setStartAt] = useState(initialStart);
  const [endAt, setEndAt] = useState(initialEnd);
  const [reason, setReason] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    if (!outletId && outlets.length > 0) {
      setOutletId(
        (selectedOutletId && outlets.some((outlet) => outlet._id === selectedOutletId)
          ? selectedOutletId
          : outlets[0]._id) ?? "",
      );
    }
  }, [outletId, outlets, selectedOutletId]);

  useEffect(() => {
    let active = true;
    if (!outletId) {
      setRecords([]);
      setLoading(false);
      return () => {
        active = false;
      };
    }

    const load = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await getOutletCodRestrictions(outletId);
        if (active) setRecords(data);
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : "Failed to load COD restrictions.");
          setRecords([]);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [outletId]);

  const selectedOutlet = outlets.find((outlet) => outlet._id === outletId) ?? null;
  const counts = useMemo(() => ({
    scheduled: records.filter((record) => record.status === "scheduled").length,
    active: records.filter((record) => record.status === "active").length,
    expired: records.filter((record) => record.status === "expired").length,
    manuallyDeactivated: records.filter((record) => record.status === "manually_deactivated").length,
  }), [records]);

  const resetForm = () => {
    setEditingId(null);
    setStartAt(initialStart());
    setEndAt(initialEnd());
    setReason("");
  };

  const refresh = async () => {
    if (!outletId) return;
    const data = await getOutletCodRestrictions(outletId);
    setRecords(data);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (!outletId) {
      setError("Select an outlet first.");
      return;
    }

    let payload: OutletCodRestrictionInput;
    try {
      payload = {
        startAt: fromIndiaDateTimeInput(startAt),
        endAt: fromIndiaDateTimeInput(endAt),
        reason: reason.trim(),
      };
      if (new Date(payload.endAt).getTime() <= new Date(payload.startAt).getTime()) {
        throw new Error("End date/time must be later than start date/time.");
      }
    } catch (validationError) {
      setError(validationError instanceof Error ? validationError.message : "Invalid date range.");
      return;
    }

    try {
      setSaving(true);
      if (editingId) {
        await updateOutletCodRestriction(outletId, editingId, payload);
        setNotice("Outlet COD restriction schedule updated.");
      } else {
        await createOutletCodRestriction(outletId, payload);
        setNotice("Outlet COD restriction scheduled.");
      }
      resetForm();
      await refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save outlet COD restriction.");
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (record: OutletCodRestrictionRecord) => {
    setEditingId(record.id);
    setStartAt(toIndiaDateTimeInput(record.startAt));
    setEndAt(toIndiaDateTimeInput(record.endAt));
    setReason(record.reason ?? "");
    setError(null);
    setNotice(null);
  };

  const handleDeactivate = async (record: OutletCodRestrictionRecord) => {
    if (!outletId) return;
    setError(null);
    setNotice(null);
    try {
      setSaving(true);
      await deactivateOutletCodRestriction(outletId, record.id);
      setNotice("Outlet COD restriction manually deactivated.");
      await refresh();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not deactivate restriction.");
    } finally {
      setSaving(false);
    }
  };

  const handleReactivate = async (record: OutletCodRestrictionRecord) => {
    if (!outletId || new Date(record.endAt).getTime() <= Date.now()) return;
    setError(null);
    setNotice(null);
    try {
      setSaving(true);
      await updateOutletCodRestriction(outletId, record.id, {
        startAt: new Date().toISOString(),
        endAt: record.endAt,
        reason: record.reason ?? "",
      });
      setNotice("Outlet COD restriction reactivated until its scheduled end time.");
      await refresh();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not reactivate restriction.");
    } finally {
      setSaving(false);
    }
  };

  if (!isOwner) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm font-medium text-amber-900">
        Outlet COD Control is available to the owner only.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="text-lg font-bold text-zinc-950">Outlet selection</h2>
            <p className="mt-1 text-sm text-zinc-500">COD availability is controlled independently for each outlet.</p>
          </div>
          <div className="w-full md:max-w-sm">
            <label htmlFor="outlet-cod-outlet" className="mb-2 block text-sm font-semibold text-zinc-700">Select outlet</label>
            <select
              id="outlet-cod-outlet"
              value={outletId}
              onChange={(event) => {
                setOutletId(event.target.value);
                resetForm();
                setError(null);
                setNotice(null);
              }}
              disabled={outletsLoading || outlets.length === 0 || saving}
              className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm text-zinc-900 outline-none focus:border-pink-600"
            >
              {outlets.length === 0 ? <option value="">No outlets available</option> : null}
              {outlets.map((outlet) => (
                <option key={outlet._id} value={outlet._id}>{outlet.name} ({outlet.code})</option>
              ))}
            </select>
          </div>
        </div>
        {selectedOutlet ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-zinc-100 px-3 py-1.5 font-semibold text-zinc-700">{selectedOutlet.code}</span>
            <span className={`rounded-full px-3 py-1.5 font-semibold ${counts.active > 0 ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800"}`}>
              {counts.active > 0 ? "COD currently blocked" : "COD currently not blocked by outlet schedule"}
            </span>
          </div>
        ) : null}
      </section>

      {error ? <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div> : null}
      {notice ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</div> : null}

      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="mb-5">
          <h2 className="text-lg font-bold text-zinc-950">{editingId ? "Update restriction schedule" : "Schedule / activate COD block"}</h2>
          <p className="mt-1 text-sm text-zinc-500">Times are entered and displayed in India Standard Time (Asia/Kolkata). COD automatically becomes available after the end time.</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="outlet-cod-start" className="mb-2 block text-sm font-semibold text-zinc-700">Block starts (IST)</label>
              <input
                id="outlet-cod-start"
                type="datetime-local"
                value={startAt}
                onChange={(event) => setStartAt(event.target.value)}
                disabled={saving || !outletId}
                required
                className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-600"
              />
            </div>
            <div>
              <label htmlFor="outlet-cod-end" className="mb-2 block text-sm font-semibold text-zinc-700">Block ends (IST)</label>
              <input
                id="outlet-cod-end"
                type="datetime-local"
                value={endAt}
                onChange={(event) => setEndAt(event.target.value)}
                disabled={saving || !outletId}
                required
                className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-600"
              />
            </div>
          </div>
          <div>
            <label htmlFor="outlet-cod-reason" className="mb-2 block text-sm font-semibold text-zinc-700">Reason (optional)</label>
            <input
              id="outlet-cod-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={500}
              placeholder="Example: Cash collection temporarily unavailable"
              disabled={saving || !outletId}
              className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-600"
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={saving || !outletId} className="rounded-xl bg-pink-700 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-800 disabled:cursor-not-allowed disabled:opacity-50">
              {saving ? "Saving..." : editingId ? "Save schedule" : "Save COD block"}
            </button>
            {editingId ? (
              <button type="button" onClick={resetForm} disabled={saving} className="rounded-xl border border-zinc-300 px-5 py-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-50">Cancel edit</button>
            ) : null}
          </div>
        </form>
      </section>

      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
        <div className="flex flex-col gap-2 border-b border-zinc-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-zinc-950">Restriction history</h2>
            <p className="text-sm text-zinc-500">Scheduled, active, expired and manually deactivated records for this outlet.</p>
          </div>
          <button type="button" onClick={() => void refresh()} disabled={loading || !outletId} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50">Refresh</button>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-zinc-500">Loading outlet COD restrictions...</div>
        ) : records.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500">No COD restriction schedules have been created for this outlet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-200 text-left">
              <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold">Start (IST)</th>
                  <th className="px-5 py-3 font-semibold">End (IST)</th>
                  <th className="px-5 py-3 font-semibold">Reason</th>
                  <th className="px-5 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {records.map((record) => (
                  <tr key={record.id}>
                    <td className="px-5 py-4 align-top">
                      <span className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${statusClass[record.status]}`}>
                        {statusLabel[record.status]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-sm text-zinc-700">{formatIndiaDateTime(record.startAt)}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-sm text-zinc-700">{formatIndiaDateTime(record.endAt)}</td>
                    <td className="max-w-xs px-5 py-4 text-sm text-zinc-600">{record.reason || "—"}</td>
                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => handleEdit(record)} disabled={saving} className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50">Edit</button>
                        {record.enabled && record.status !== "expired" ? (
                          <button type="button" onClick={() => void handleDeactivate(record)} disabled={saving} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50">Deactivate</button>
                        ) : new Date(record.endAt).getTime() > Date.now() ? (
                          <button type="button" onClick={() => void handleReactivate(record)} disabled={saving} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">Reactivate now</button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
