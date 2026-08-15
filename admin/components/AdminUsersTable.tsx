"use client";

import {
  useEffect,
  useState,
} from "react";

import {
  getAdminUsers,
  updateAdminRole,
  updateAdminStatus,
  type AdminUser,
} from "@/lib/api";

import AdminUserForm from "./AdminUserForm";


const formatDate = (
  value: string
): string => {

  const date =
    new Date(value);

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return "—";
  }

  return date.toLocaleString(
    "en-IN",
    {
      dateStyle: "medium",
      timeStyle: "short",
    }
  );
};


export default function AdminUsersTable() {

  const [
    users,
    setUsers,
  ] = useState<AdminUser[]>([]);

  const [
    loading,
    setLoading,
  ] = useState(true);

  const [
    error,
    setError,
  ] = useState<
    string | null
  >(null);

  const [
    showForm,
    setShowForm,
  ] = useState(false);

  const [
    statusSaving,
    setStatusSaving,
  ] = useState<
    string | null
  >(null);

  const [
    roleSaving,
    setRoleSaving,
  ] = useState<
    string | null
  >(null);


  const loadUsers =
    async (): Promise<void> => {

      try {

        setLoading(true);
        setError(null);

        const data =
          await getAdminUsers();

        setUsers(data);

      } catch (error) {

        console.error(
          "Admin users load error:",
          error
        );

        setError(
          error instanceof Error
            ? error.message
            : "Failed to load admin users"
        );

      } finally {

        setLoading(false);
      }
    };


  useEffect(() => {
    void loadUsers();
  }, []);


  const handleCreated =
    (
      user: AdminUser
    ) => {

      setUsers(
        (current) => [
          user,
          ...current,
        ]
      );

      setShowForm(false);
    };


  const handleStatus =
    async (
      user: AdminUser
    ) => {

      try {

        setStatusSaving(
          user._id
        );

        const updated =
          await updateAdminStatus(
            user._id,
            !user.active
          );

        setUsers(
          (current) =>
            current.map(
              (item) =>
                item._id ===
                updated._id
                  ? updated
                  : item
            )
        );

      } catch (error) {

        console.error(
          "Admin status error:",
          error
        );

        setError(
          error instanceof Error
            ? error.message
            : "Failed to update status"
        );

      } finally {

        setStatusSaving(
          null
        );
      }
    };


  const handleRoleChange =
    async (
      user: AdminUser,
      role:
        | "owner"
        | "manager"
    ) => {

      if (
        user.role === role
      ) {
        return;
      }


      const confirmed =
        window.confirm(
          `Change ${user.name}'s role to ${role}?`
        );


      if (!confirmed) {
        return;
      }


      try {

        setRoleSaving(
          user._id
        );


        const updated =
          await updateAdminRole(
            user._id,
            role
          );


        setUsers(
          (current) =>
            current.map(
              (item) =>
                item._id ===
                updated._id
                  ? updated
                  : item
            )
        );

      } catch (error) {

        console.error(
          "Admin role update error:",
          error
        );

        setError(
          error instanceof Error
            ? error.message
            : "Failed to update role"
        );

      } finally {

        setRoleSaving(
          null
        );
      }
    };


  if (loading) {

    return (
      <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-zinc-500">
        Loading staff...
      </div>
    );
  }


  if (
    error &&
    users.length === 0
  ) {

    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6">

        <p className="font-semibold text-red-700">
          Failed to load staff
        </p>

        <p className="mt-1 text-sm text-red-600">
          {error}
        </p>

        <button
          type="button"
          onClick={() => {
            void loadUsers();
          }}
          className="mt-4 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white"
        >
          Retry
        </button>

      </div>
    );
  }


  return (
    <>
      <div className="space-y-5">

        {/* HEADER */}

        <div className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm md:flex-row md:items-center md:justify-between">

          <div>

            <h2 className="text-lg font-bold text-zinc-900">
              Admin & Staff
            </h2>

            <p className="mt-1 text-sm text-zinc-500">
              Manage owner and manager accounts.
            </p>

          </div>


          <div className="flex gap-2">

            <button
              type="button"
              onClick={() => {
                void loadUsers();
              }}
              className="rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              Refresh
            </button>


            <button
              type="button"
              onClick={() => {
                setError(null);
                setShowForm(true);
              }}
              className="rounded-xl bg-pink-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-pink-700"
            >
              + Add Manager
            </button>

          </div>

        </div>


        {/* ERROR */}

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}


        {/* TABLE */}

        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">

          {users.length === 0 ? (

            <div className="p-10 text-center text-zinc-500">
              No admin users found.
            </div>

          ) : (

            <div className="overflow-x-auto">

              <table className="w-full min-w-[950px] text-left">

                <thead className="bg-zinc-50">

                  <tr>

                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                      Name
                    </th>

                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                      Email
                    </th>

                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                      Role
                    </th>

                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                      Status
                    </th>

                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                      Created
                    </th>

                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                      Actions
                    </th>

                  </tr>

                </thead>


                <tbody className="divide-y divide-zinc-100">

                  {users.map(
                    (user) => (

                      <tr
                        key={
                          user._id
                        }
                        className="hover:bg-zinc-50"
                      >

                        <td className="px-6 py-5">

                          <p className="font-semibold text-zinc-900">
                            {
                              user.name
                            }
                          </p>

                        </td>


                        <td className="px-6 py-5 text-sm text-zinc-600">
                          {
                            user.email
                          }
                        </td>


                        <td className="px-6 py-5">

                          <select
                            value={
                              user.role
                            }
                            disabled={
                              roleSaving ===
                              user._id
                            }
                            onChange={(event) => {
                              void handleRoleChange(
                                user,
                                event.target
                                  .value as
                                  | "owner"
                                  | "manager"
                              );
                            }}
                            className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold capitalize outline-none focus:border-pink-500 disabled:opacity-50"
                          >

                            <option value="owner">
                              Owner
                            </option>

                            <option value="manager">
                              Manager
                            </option>

                          </select>

                        </td>


                        <td className="px-6 py-5">

                          {user.active ? (

                            <span className="inline-flex rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                              Active
                            </span>

                          ) : (

                            <span className="inline-flex rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-700">
                              Inactive
                            </span>

                          )}

                        </td>


                        <td className="whitespace-nowrap px-6 py-5 text-sm text-zinc-500">
                          {
                            formatDate(
                              user.createdAt
                            )
                          }
                        </td>


                        <td className="px-6 py-5">

                          <button
                            type="button"
                            disabled={
                              statusSaving ===
                              user._id
                            }
                            onClick={() => {
                              void handleStatus(
                                user
                              );
                            }}
                            className={[
                              "rounded-xl px-4 py-2 text-sm font-semibold transition",
                              user.active
                                ? "border border-red-200 text-red-600 hover:bg-red-50"
                                : "bg-emerald-600 text-white hover:bg-emerald-700",
                              statusSaving ===
                              user._id
                                ? "cursor-not-allowed opacity-50"
                                : "",
                            ].join(" ")}
                          >
                            {statusSaving ===
                            user._id
                              ? "Saving..."
                              : user.active
                                ? "Deactivate"
                                : "Activate"}
                          </button>

                        </td>

                      </tr>

                    )
                  )}

                </tbody>

              </table>

            </div>

          )}

        </div>

      </div>


      {/* FORM */}

      {showForm && (

        <AdminUserForm
          onSaved={
            handleCreated
          }
          onCancel={() => {
            setShowForm(
              false
            );
          }}
        />

      )}
    </>
  );
}