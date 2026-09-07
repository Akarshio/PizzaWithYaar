"use client";

import {
  FormEvent,
  useState,
} from "react";

import {
  changeCounterPassword,
  type CounterUser,
} from "@/lib/api";

interface CounterPasswordFormProps {
  user: CounterUser;
  onSaved: (user: CounterUser) => void;
  onCancel: () => void;
}

export default function CounterPasswordForm({
  user,
  onSaved,
  onCancel,
}: CounterPasswordFormProps) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    setError(null);

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    try {
      setSaving(true);

      const updated =
        await changeCounterPassword(
          user.id,
          password
        );

      onSaved(updated);
    } catch (error) {
      console.error(
        "Counter password change error:",
        error
      );

      setError(
        error instanceof Error
          ? error.message
          : "Failed to change counter password"
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close password form"
        onClick={onCancel}
        className="absolute inset-0 bg-black/40"
      />

      <div className="absolute right-0 top-0 h-full w-full max-w-lg overflow-y-auto bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-400 bg-white px-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-pink-700">
              Counter Staff
            </p>
            <h2 className="mt-1 text-xl font-bold text-zinc-950">
              Change Password
            </h2>
            <p className="mt-1 text-sm text-zinc-600">
              {user.name} · {user.userId}
            </p>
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
              htmlFor="counter-new-password"
              className="mb-2 block text-sm font-medium text-zinc-800"
            >
              New Password
            </label>
            <input
              id="counter-new-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) =>
                setPassword(event.target.value)
              }
              className="w-full rounded-xl border border-zinc-400 px-4 py-3 outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
              disabled={saving}
            />
          </div>

          <div>
            <label
              htmlFor="counter-confirm-password"
              className="mb-2 block text-sm font-medium text-zinc-800"
            >
              Confirm Password
            </label>
            <input
              id="counter-confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) =>
                setConfirmPassword(event.target.value)
              }
              className="w-full rounded-xl border border-zinc-400 px-4 py-3 outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
              disabled={saving}
            />
          </div>

          {error && (
            <div className="rounded-xl border border-red-300 bg-red-100 p-4 text-sm text-red-900">
              {error}
            </div>
          )}

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            Changing the password immediately logs out all counter devices.
          </div>

          <div className="flex gap-3">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="flex-1 rounded-xl border border-zinc-400 px-4 py-3 font-semibold text-zinc-800 hover:bg-zinc-200 disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={saving}
              className="flex-1 rounded-xl bg-pink-700 px-4 py-3 font-semibold text-white hover:bg-pink-800 disabled:opacity-50"
            >
              {saving ? "Changing..." : "Change Password"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
