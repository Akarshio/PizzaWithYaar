"use client";

import {
  FormEvent,
  useState,
} from "react";

import {
  createAdminUser,
  type AdminUser,
} from "@/lib/api";

interface AdminUserFormProps {
  onSaved: (
    user: AdminUser
  ) => void;

  onCancel: () => void;
}

export default function AdminUserForm({
  onSaved,
  onCancel,
}: AdminUserFormProps) {

  const [
    name,
    setName,
  ] = useState("");

  const [
    email,
    setEmail,
  ] = useState("");

  const [
    password,
    setPassword,
  ] = useState("");

  const [
    saving,
    setSaving,
  ] = useState(false);

  const [
    error,
    setError,
  ] = useState<
    string | null
  >(null);


  const handleSubmit =
    async (
      event: FormEvent<HTMLFormElement>
    ) => {

      event.preventDefault();

      setError(null);


      const trimmedName =
        name.trim();

      const trimmedEmail =
        email
          .trim()
          .toLowerCase();


      if (!trimmedName) {
        setError(
          "Name is required."
        );
        return;
      }


      if (
        !trimmedEmail
      ) {
        setError(
          "Email is required."
        );
        return;
      }


      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
          trimmedEmail
        )
      ) {
        setError(
          "Enter a valid email address."
        );
        return;
      }


      if (
        password.length < 6
      ) {
        setError(
          "Password must be at least 6 characters."
        );
        return;
      }


      try {

        setSaving(true);


        const created =
          await createAdminUser({
            name:
              trimmedName,

            email:
              trimmedEmail,

            password,

            role:
              "manager",
          });


        onSaved(
          created
        );

      } catch (error) {

        console.error(
          "Create manager error:",
          error
        );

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

        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-200 bg-white px-6 py-5">

          <div>

            <p className="text-xs font-semibold uppercase tracking-wide text-pink-600">
              Staff Management
            </p>

            <h2 className="mt-1 text-xl font-bold text-zinc-900">
              Add Manager
            </h2>

          </div>


          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-zinc-300 px-3 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
          >
            Close
          </button>

        </div>


        <form
          onSubmit={
            handleSubmit
          }
          className="space-y-6 p-6"
        >

          {/* NAME */}

          <div>

            <label
              htmlFor="manager-name"
              className="mb-2 block text-sm font-medium text-zinc-700"
            >
              Manager Name
            </label>

            <input
              id="manager-name"
              type="text"
              value={name}
              onChange={(event) =>
                setName(
                  event.target.value
                )
              }
              placeholder="Counter Manager"
              className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500 focus:ring-2 focus:ring-pink-100"
            />

          </div>


          {/* EMAIL */}

          <div>

            <label
              htmlFor="manager-email"
              className="mb-2 block text-sm font-medium text-zinc-700"
            >
              Email
            </label>

            <input
              id="manager-email"
              type="email"
              value={email}
              onChange={(event) =>
                setEmail(
                  event.target.value
                )
              }
              placeholder="manager@pizzawithyaar.com"
              autoComplete="off"
              className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500 focus:ring-2 focus:ring-pink-100"
            />

          </div>


          {/* PASSWORD */}

          <div>

            <label
              htmlFor="manager-password"
              className="mb-2 block text-sm font-medium text-zinc-700"
            >
              Temporary Password
            </label>

            <input
              id="manager-password"
              type="password"
              value={password}
              onChange={(event) =>
                setPassword(
                  event.target.value
                )
              }
              placeholder="Minimum 6 characters"
              autoComplete="new-password"
              className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500 focus:ring-2 focus:ring-pink-100"
            />

            <p className="mt-2 text-xs text-zinc-400">
              Give this password to the manager securely.
            </p>

          </div>


          {/* ROLE */}

          <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4">

            <p className="text-sm font-semibold text-zinc-900">
              Role
            </p>

            <p className="mt-1 text-sm text-zinc-500">
              Manager
            </p>

            <p className="mt-3 text-xs leading-5 text-zinc-500">
              Managers can handle orders, menu availability and view offers, but cannot access sales or owner-only management.
            </p>

          </div>


          {/* ERROR */}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}


          {/* ACTIONS */}

          <div className="flex justify-end gap-3 border-t border-zinc-200 pt-5">

            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="rounded-xl border border-zinc-300 px-5 py-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              Cancel
            </button>


            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-pink-600 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving
                ? "Creating..."
                : "Create Manager"}
            </button>

          </div>

        </form>

      </div>
    </div>
  );
}