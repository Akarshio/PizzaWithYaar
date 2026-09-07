"use client";

import {
  useEffect,
  useState,
} from "react";

import {
  getCounterUsers,
  logoutAllCounterSessions,
  updateCounterStatus,
  type CounterUser,
} from "@/lib/api";

import CounterPasswordForm from "./CounterPasswordForm";

interface StoredAdminUser {
  role?: "owner" | "manager";
}

const ADMIN_USER_KEY =
  "pwy_admin_user";

export default function CounterStaffTable() {
  const [users, setUsers] =
    useState<CounterUser[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState<string | null>(null);

  const [passwordUser, setPasswordUser] =
    useState<CounterUser | null>(null);

  const [busyId, setBusyId] =
    useState<string | null>(null);

  const [accessDenied, setAccessDenied] =
    useState(false);

  const loadUsers = async () => {
    try {
      setLoading(true);
      setError(null);
      setAccessDenied(false);

      const stored =
        sessionStorage.getItem(
          ADMIN_USER_KEY
        );

      if (!stored) {
        setAccessDenied(true);
        return;
      }

      const currentUser =
        JSON.parse(stored) as StoredAdminUser;

      if (currentUser.role !== "owner") {
        setAccessDenied(true);
        return;
      }

      const data =
        await getCounterUsers();

      setUsers(data);
    } catch (error) {
      console.error(
        "Counter users load error:",
        error
      );

      setError(
        error instanceof Error
          ? error.message
          : "Failed to load counter users"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
  }, []);

  const handleStatus = async (
    user: CounterUser
  ) => {
    const action = user.active
      ? "deactivate"
      : "activate";

    const confirmed = window.confirm(
      `Are you sure you want to ${action} ${user.name}?`
    );

    if (!confirmed) return;

    try {
      setBusyId(user.id);
      setError(null);

      const updated =
        await updateCounterStatus(
          user.id,
          !user.active
        );

      setUsers((current) =>
        current.map((item) =>
          item.id === updated.id
            ? updated
            : item
        )
      );
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Failed to update counter status"
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleLogoutAll = async (
    user: CounterUser
  ) => {
    const confirmed = window.confirm(
      `Logout ${user.name} from every counter device?`
    );

    if (!confirmed) return;

    try {
      setBusyId(user.id);
      setError(null);

      const count =
        await logoutAllCounterSessions(
          user.id
        );

      window.alert(
        count > 0
          ? `${count} counter session(s) logged out.`
          : "No active counter sessions."
      );
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Failed to logout counter sessions"
      );
    } finally {
      setBusyId(null);
    }
  };

  const handlePasswordSaved = (
    updated: CounterUser
  ) => {
    setUsers((current) =>
      current.map((item) =>
        item.id === updated.id
          ? updated
          : item
      )
    );

    setPasswordUser(null);

    window.alert(
      "Counter password changed. All counter devices must login again."
    );
  };

  if (accessDenied) {
    return (
      <div className="rounded-2xl border border-red-300 bg-red-100 p-8">
        <h2 className="text-lg font-bold text-red-900">
          Owner access required
        </h2>
        <p className="mt-1 text-sm text-red-900">
          Counter Staff management is available only to the owner.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-zinc-400 bg-white p-8 text-center text-zinc-600 shadow-sm">
        Loading counter staff...
      </div>
    );
  }

  return (
    <>
      <div className="rounded-2xl border border-zinc-400 bg-white shadow-sm">
        <div className="border-b border-zinc-400 px-6 py-5">
          <h2 className="text-lg font-bold text-zinc-950">
            Counter Staff
          </h2>
          <p className="mt-1 text-sm text-zinc-600">
            Manage counter access, passwords and active sessions.
          </p>
        </div>

        {error && (
          <div className="mx-6 mt-5 rounded-xl border border-red-300 bg-red-100 p-4 text-sm text-red-900">
            {error}
          </div>
        )}

        <div className="divide-y divide-zinc-200">
          {users.length === 0 ? (
            <div className="p-8 text-center text-zinc-600">
              No counter users found.
            </div>
          ) : (
            users.map((user) => (
              <div
                key={user.id}
                className="flex flex-col gap-5 px-6 py-5 lg:flex-row lg:items-center lg:justify-between"
              >
                <div>
                  <div className="flex items-center gap-3">
                    <h3 className="font-semibold text-zinc-950">
                      {user.name}
                    </h3>

                    <span
                      className={[
                        "rounded-full px-3 py-1 text-xs font-semibold",
                        user.active
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-zinc-200 text-zinc-700",
                      ].join(" ")}
                    >
                      {user.active
                        ? "Active"
                        : "Inactive"}
                    </span>
                  </div>

                  <p className="mt-1 text-sm text-zinc-600">
                    User ID:{" "}
                    <span className="font-medium text-zinc-800">
                      {user.userId}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPasswordUser(user)
                    }
                    disabled={busyId === user.id}
                    className="rounded-xl border border-zinc-400 px-4 py-2.5 text-sm font-semibold text-zinc-800 hover:bg-zinc-200 disabled:opacity-50"
                  >
                    Change Password
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void handleLogoutAll(user)
                    }
                    disabled={busyId === user.id}
                    className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                  >
                    Logout All Sessions
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void handleStatus(user)
                    }
                    disabled={busyId === user.id}
                    className={[
                      "rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50",
                      user.active
                        ? "border border-red-300 bg-red-100 text-red-900 hover:bg-red-100"
                        : "bg-emerald-600 text-white hover:bg-emerald-700",
                    ].join(" ")}
                  >
                    {user.active
                      ? "Deactivate"
                      : "Activate"}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {passwordUser && (
        <CounterPasswordForm
          user={passwordUser}
          onSaved={handlePasswordSaved}
          onCancel={() =>
            setPasswordUser(null)
          }
        />
      )}
    </>
  );
}
