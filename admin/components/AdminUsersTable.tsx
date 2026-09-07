"use client";

import {
  useEffect,
  useState,
} from "react";

import {
  getAdminUsers,
  getOutlets,
  updateAdminRole,
  updateAdminStatus,
  type AdminUser,
  type Outlet,
} from "@/lib/api";

import AdminUserForm from "./AdminUserForm";

const formatDate = (value: string): string => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
};

export default function AdminUsersTable() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [statusSaving, setStatusSaving] = useState<string | null>(null);
  const [roleSaving, setRoleSaving] = useState<string | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);

      const [usersData, outletsData] = await Promise.all([
        getAdminUsers(),
        getOutlets(),
      ]);

      setUsers(usersData);
      setOutlets(outletsData);
    } catch (error) {
      console.error("Admin users load error:", error);
      setError(
        error instanceof Error
          ? error.message
          : "Failed to load staff"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleCreated = (user: AdminUser) => {
    setUsers((current) => [user, ...current]);
    setShowForm(false);
  };

  const handleStatus = async (user: AdminUser) => {
    try {
      setStatusSaving(user._id);
      setError(null);

      const updated = await updateAdminStatus(
        user._id,
        !user.active
      );

      setUsers((current) =>
        current.map((item) =>
          item._id === updated._id ? updated : item
        )
      );
    } catch (error) {
      console.error("Admin status error:", error);
      setError(
        error instanceof Error
          ? error.message
          : "Failed to update status"
      );
    } finally {
      setStatusSaving(null);
    }
  };

  const handleRole = async (
    user: AdminUser,
    role: "owner" | "manager",
    nextOutletId?: string
  ) => {
    if (
      role === user.role &&
      (role !== "manager" ||
        (nextOutletId ?? null) === (user.outletId ?? null))
    ) {
      return;
    }

    if (
      role === "manager" &&
      !nextOutletId
    ) {
      setError("Select an outlet for the manager.");
      return;
    }

    const confirmed = window.confirm(
      role === "manager"
        ? `Assign ${user.name} to the selected outlet?`
        : `Change ${user.name}'s role to ${role}?`
    );

    if (!confirmed) {
      return;
    }

    try {
      setRoleSaving(user._id);
      setError(null);

      const updated = await updateAdminRole(
        user._id,
        role === "manager"
          ? {
              role,
              outletId: nextOutletId!,
            }
          : {
              role,
              outletId: null,
            }
      );

      setUsers((current) =>
        current.map((item) =>
          item._id === updated._id ? updated : item
        )
      );
    } catch (error) {
      console.error("Admin role update error:", error);
      setError(
        error instanceof Error
          ? error.message
          : "Failed to update role"
      );
    } finally {
      setRoleSaving(null);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-zinc-400 bg-white p-8 text-center text-zinc-600">
        Loading staff...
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
          + Add Manager
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-100 p-4 text-sm text-red-900">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-zinc-400 bg-white shadow-sm">
        <table className="w-full min-w-[1000px] text-left">
          <thead className="bg-zinc-200">
            <tr>
              <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Name
              </th>
              <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Email
              </th>
              <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Role
              </th>
              <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Outlet
              </th>
              <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Status
              </th>
              <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Created
              </th>
              <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Actions
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-zinc-100">
            {users.map((user) => {
              const outlet = outlets.find(
                (item) => item._id === user.outletId
              );

              return (
                <tr key={user._id}>
                  <td className="px-6 py-5">
                    <p className="font-semibold text-zinc-950">
                      {user.name}
                    </p>
                  </td>

                  <td className="px-6 py-5 text-sm text-zinc-700">
                    {user.email}
                  </td>

                  <td className="px-6 py-5">
                    <span className="rounded-full bg-zinc-200 px-3 py-1 text-xs font-semibold capitalize text-zinc-800">
                      {user.role}
                    </span>
                  </td>

                  <td className="px-6 py-5">
                    {user.role === "manager" ? (
                      <select
                        value={user.outletId ?? ""}
                        disabled={roleSaving === user._id}
                        onChange={(event) => {
                          void handleRole(
                            user,
                            "manager",
                            event.target.value
                          );
                        }}
                        className="rounded-xl border border-zinc-400 bg-white px-3 py-2 text-sm outline-none focus:border-pink-600"
                      >
                        <option value="">
                          Select outlet
                        </option>

                        {outlets
                          .filter((item) => item.active)
                          .map((item) => (
                            <option
                              key={item._id}
                              value={item._id}
                            >
                              {item.name}
                            </option>
                          ))}
                      </select>
                    ) : (
                      <span className="text-sm text-zinc-500">
                        All outlets
                      </span>
                    )}

                    {user.role === "manager" &&
                      outlet &&
                      outlet.active === false && (
                        <p className="mt-1 text-xs text-red-900">
                          Assigned outlet is inactive
                        </p>
                      )}
                  </td>

                  <td className="px-6 py-5">
                    <span
                      className={
                        user.active
                          ? "rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700"
                          : "rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-900"
                      }
                    >
                      {user.active ? "Active" : "Inactive"}
                    </span>
                  </td>

                  <td className="whitespace-nowrap px-6 py-5 text-sm text-zinc-600">
                    {formatDate(user.createdAt)}
                  </td>

                  <td className="px-6 py-5">
                    <button
                      type="button"
                      disabled={statusSaving === user._id}
                      onClick={() => {
                        void handleStatus(user);
                      }}
                      className="rounded-xl border border-zinc-400 px-3 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-200 disabled:opacity-50"
                    >
                      {statusSaving === user._id
                        ? "Saving..."
                        : user.active
                          ? "Deactivate"
                          : "Activate"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {showForm && (
        <AdminUserForm
          onSaved={handleCreated}
          onCancel={() => setShowForm(false)}
        />
      )}
    </div>
  );
}
