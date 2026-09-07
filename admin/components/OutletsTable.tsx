"use client";

import {
  useEffect,
  useState,
} from "react";

import {
  createOutlet,
  getOutlets,
  updateOutletStatus,
  type Outlet,
} from "@/lib/api";

export default function OutletsTable() {
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const loadOutlets = async () => {
    try {
      setLoading(true);
      setError(null);
      setOutlets(await getOutlets());
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Failed to load outlets"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOutlets();
  }, []);

  const handleCreate = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    setError(null);

    if (!code.trim() || !name.trim()) {
      setError("Outlet code and name are required.");
      return;
    }

    try {
      setSaving(true);

      const outlet = await createOutlet({
        code: code.trim(),
        name: name.trim(),
      });

      setOutlets((current) => [...current, outlet]);
      setCode("");
      setName("");
      setShowForm(false);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Failed to create outlet"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (outlet: Outlet) => {
    try {
      setError(null);

      const updated = await updateOutletStatus(
        outlet._id,
        !outlet.active
      );

      setOutlets((current) =>
        current.map((item) =>
          item._id === updated._id ? updated : item
        )
      );
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Failed to update outlet status"
      );
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-zinc-400 bg-white p-8 text-center text-zinc-600">
        Loading outlets...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => {
            setShowForm(true);
            setError(null);
          }}
          className="rounded-xl bg-pink-700 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-800"
        >
          + Create Outlet
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-100 p-4 text-sm text-red-900">
          {error}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl border border-zinc-400 bg-white p-6 shadow-sm"
        >
          <h2 className="text-lg font-bold text-zinc-950">
            Create Outlet
          </h2>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-2 block text-sm font-medium text-zinc-800">
                Outlet Code
              </label>
              <input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="DHAKA"
                disabled={saving}
                className="w-full rounded-xl border border-zinc-400 px-4 py-3 outline-none focus:border-pink-600"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium text-zinc-800">
                Outlet Name
              </label>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Pizza With Yaar - Dhaka Branch"
                disabled={saving}
                className="w-full rounded-xl border border-zinc-400 px-4 py-3 outline-none focus:border-pink-600"
              />
            </div>
          </div>

          <div className="mt-5 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setCode("");
                setName("");
              }}
              disabled={saving}
              className="rounded-xl border border-zinc-400 px-4 py-2.5 text-sm font-semibold"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-pink-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? "Creating..." : "Create Outlet"}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-2xl border border-zinc-400 bg-white shadow-sm">
        <table className="w-full min-w-[700px] text-left">
          <thead className="bg-zinc-200">
            <tr>
              <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Code
              </th>
              <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Outlet
              </th>
              <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Status
              </th>
              <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Action
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-zinc-100">
            {outlets.map((outlet) => (
              <tr key={outlet._id}>
                <td className="px-6 py-5 font-semibold text-zinc-950">
                  {outlet.code}
                </td>

                <td className="px-6 py-5 text-zinc-800">
                  {outlet.name}
                </td>

                <td className="px-6 py-5">
                  <span
                    className={
                      outlet.active
                        ? "rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700"
                        : "rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-900"
                    }
                  >
                    {outlet.active ? "Active" : "Inactive"}
                  </span>
                </td>

                <td className="px-6 py-5">
                  <button
                    type="button"
                    onClick={() => {
                      void handleStatus(outlet);
                    }}
                    className="rounded-xl border border-zinc-400 px-4 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-200"
                  >
                    {outlet.active ? "Deactivate" : "Activate"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
