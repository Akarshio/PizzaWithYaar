"use client";

import {
  FormEvent,
  useEffect,
  useState,
} from "react";

import {
  createAdminUser,
  getOutlets,
  type AdminUser,
  type Outlet,
} from "@/lib/api";

interface AdminUserFormProps {
  onSaved: (user: AdminUser) => void;
  onCancel: () => void;
}

export default function AdminUserForm({
  onSaved,
  onCancel,
}: AdminUserFormProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [outletId, setOutletId] = useState("");
  const [loadingOutlets, setLoadingOutlets] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadOutlets = async () => {
      try {
        setLoadingOutlets(true);
        const data = await getOutlets();
        setOutlets(data.filter((outlet) => outlet.active));
        if (data.length === 1 && data[0].active) {
          setOutletId(data[0]._id);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load outlets"
        );
      } finally {
        setLoadingOutlets(false);
      }
    };

    void loadOutlets();
  }, []);

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedName) {
      setError("Name is required.");
      return;
    }

    if (!trimmedEmail) {
      setError("Email is required.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if (!outletId) {
      setError("Select an outlet for this manager.");
      return;
    }

    try {
      setSaving(true);

      const created = await createAdminUser({
        name: trimmedName,
        email: trimmedEmail,
        password,
        role: "manager",
        outletId,
      });

      onSaved(created);
    } catch (error) {
      console.error("Create manager error:", error);
      setError(
        error instanceof Error
          ? error.message
          : "Failed to create manager"
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close manager form"
        onClick={onCancel}
        className="absolute inset-0 bg-black/40"
      />

      <div className="absolute right-0 top-0 h-full w-full max-w-lg overflow-y-auto bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-400 bg-white px-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-pink-700">
              Staff Management
            </p>
            <h2 className="mt-1 text-xl font-bold text-zinc-950">
              Add Manager
            </h2>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-zinc-400 px-3 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-200"
          >
            Close
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-6 p-6"
        >
          <div>
            <label
              htmlFor="manager-name"
              className="mb-2 block text-sm font-medium text-zinc-800"
            >
              Manager Name
            </label>
            <input
              id="manager-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Counter Manager"
              disabled={saving}
              className="w-full rounded-xl border border-zinc-400 px-4 py-3 outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
            />
          </div>

          <div>
            <label
              htmlFor="manager-email"
              className="mb-2 block text-sm font-medium text-zinc-800"
            >
              Email
            </label>
            <input
              id="manager-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="manager@pizzawithyaar.com"
              disabled={saving}
              className="w-full rounded-xl border border-zinc-400 px-4 py-3 outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
            />
          </div>

          <div>
            <label
              htmlFor="manager-password"
              className="mb-2 block text-sm font-medium text-zinc-800"
            >
              Password
            </label>
            <input
              id="manager-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={saving}
              className="w-full rounded-xl border border-zinc-400 px-4 py-3 outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
            />
          </div>

          <div>
            <label
              htmlFor="manager-outlet"
              className="mb-2 block text-sm font-medium text-zinc-800"
            >
              Assign Outlet
            </label>

            <select
              id="manager-outlet"
              value={outletId}
              onChange={(event) => setOutletId(event.target.value)}
              disabled={saving || loadingOutlets}
              className="w-full rounded-xl border border-zinc-400 px-4 py-3 outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
            >
              <option value="">
                {loadingOutlets
                  ? "Loading outlets..."
                  : "Select outlet"}
              </option>

              {outlets.map((outlet) => (
                <option
                  key={outlet._id}
                  value={outlet._id}
                >
                  {outlet.name} ({outlet.code})
                </option>
              ))}
            </select>
          </div>

          {error && (
            <div className="rounded-xl border border-red-300 bg-red-100 p-4 text-sm text-red-900">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-3 border-t border-zinc-400 pt-5">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="rounded-xl border border-zinc-400 px-5 py-3 text-sm font-semibold text-zinc-800 hover:bg-zinc-200 disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={saving || loadingOutlets}
              className="rounded-xl bg-pink-700 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? "Creating..." : "Create Manager"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
