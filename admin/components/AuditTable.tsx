"use client";

import {
  useCallback,
  useEffect,
  useState,
} from "react";

import {
  getAuditLogs,
  type AuditLog,
} from "@/lib/api";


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


const formatMetadata = (
  metadata?: Record<
    string,
    unknown
  >
): string => {
  if (!metadata) {
    return "—";
  }

  try {
    return JSON.stringify(
      metadata
    );
  } catch {
    return "—";
  }
};


export default function AuditTable() {

  const [
    logs,
    setLogs,
  ] = useState<AuditLog[]>([]);


  const [
    loading,
    setLoading,
  ] = useState(true);


  const [
    refreshing,
    setRefreshing,
  ] = useState(false);


  const [
    error,
    setError,
  ] = useState<string | null>(
    null
  );


  const [
    action,
    setAction,
  ] = useState("");


  const [
    orderId,
    setOrderId,
  ] = useState("");


  const loadLogs = useCallback(
    async (
      actionFilter?: string,
      orderFilter?: string,
      initial = false
    ) => {

      try {

        if (initial) {
          setLoading(true);
        } else {
          setRefreshing(true);
        }

        setError(null);


        const data =
          await getAuditLogs({
            limit: 200,

            action:
              actionFilter?.trim() ||
              undefined,

            orderId:
              orderFilter?.trim() ||
              undefined,
          });


        setLogs(data);

      } catch (error) {

        console.error(
          "Audit logs error:",
          error
        );

        setError(
          error instanceof Error
            ? error.message
            : "Failed to load audit logs"
        );

      } finally {

        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );


  useEffect(() => {
    void loadLogs(
      "",
      "",
      true
    );
  }, [loadLogs]);


  const applyFilters =
    async () => {

      await loadLogs(
        action,
        orderId
      );
    };


  const clearFilters =
    async () => {

      setAction("");
      setOrderId("");

      await loadLogs(
        "",
        ""
      );
    };


  if (loading) {
    return (
      <div className="rounded-2xl border border-zinc-400 bg-white p-8 text-center text-zinc-600 shadow-sm">
        Loading audit logs...
      </div>
    );
  }


  if (
    error &&
    logs.length === 0
  ) {
    return (
      <div className="rounded-2xl border border-red-300 bg-red-100 p-6">

        <p className="font-semibold text-red-900">
          Failed to load audit logs
        </p>

        <p className="mt-1 text-sm text-red-900">
          {error}
        </p>

        <button
          type="button"
          onClick={() => {
            void loadLogs(
              action,
              orderId,
              true
            );
          }}
          className="mt-4 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
        >
          Retry
        </button>

      </div>
    );
  }


  return (
    <div className="space-y-5">

      {/* FILTERS */}

      <div className="rounded-2xl border border-zinc-400 bg-white p-5 shadow-sm">

        <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto]">

          <div>

            <label
              htmlFor="audit-action"
              className="mb-2 block text-sm font-medium text-zinc-800"
            >
              Action
            </label>

            <input
              id="audit-action"
              type="text"
              value={action}
              onChange={(event) => {
                setAction(
                  event.target.value
                );
              }}
              placeholder="PAYMENT_CONFIRMED"
              className="w-full rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none transition focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
            />

          </div>


          <div>

            <label
              htmlFor="audit-order"
              className="mb-2 block text-sm font-medium text-zinc-800"
            >
              Order ID
            </label>

            <input
              id="audit-order"
              type="text"
              value={orderId}
              onChange={(event) => {
                setOrderId(
                  event.target.value
                );
              }}
              placeholder="PWY-..."
              className="w-full rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none transition focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
            />

          </div>


          <div className="flex items-end gap-2">

            <button
              type="button"
              disabled={refreshing}
              onClick={() => {
                void applyFilters();
              }}
              className="rounded-xl bg-zinc-900 px-5 py-3 text-sm font-semibold text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {refreshing
                ? "Loading..."
                : "Apply"}
            </button>


            <button
              type="button"
              disabled={refreshing}
              onClick={() => {
                void clearFilters();
              }}
              className="rounded-xl border border-zinc-400 px-4 py-3 text-sm font-semibold text-zinc-800 hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Clear
            </button>

          </div>

        </div>


        {error && logs.length > 0 && (
          <div className="mt-4 rounded-xl border border-red-300 bg-red-100 px-4 py-3 text-sm text-red-900">
            {error}
          </div>
        )}

      </div>


      {/* TABLE */}

      <div className="overflow-hidden rounded-2xl border border-zinc-400 bg-white shadow-sm">

        <div className="flex items-center justify-between border-b border-zinc-400 px-6 py-5">

          <div>

            <h2 className="text-lg font-bold text-zinc-950">
              Audit Logs
            </h2>

            <p className="mt-1 text-sm text-zinc-600">
              {logs.length} log entries
            </p>

          </div>


          <button
            type="button"
            disabled={refreshing}
            onClick={() => {
              void applyFilters();
            }}
            className="rounded-xl border border-zinc-400 px-4 py-2.5 text-sm font-semibold text-zinc-800 hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Refresh
          </button>

        </div>


        {logs.length === 0 ? (

          <div className="p-10 text-center">

            <p className="font-semibold text-zinc-900">
              No audit logs found.
            </p>

            <p className="mt-1 text-sm text-zinc-600">
              Try clearing your filters.
            </p>

          </div>

        ) : (

          <div className="overflow-x-auto">

            <table className="w-full min-w-[1100px] text-left">

              <thead className="bg-zinc-200">

                <tr>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Action
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Order
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Payment
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Device
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Metadata
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Time
                  </th>

                </tr>

              </thead>


              <tbody className="divide-y divide-zinc-100">

                {logs.map(
                  (log) => (

                    <tr
                      key={
                        log._id
                      }
                      className="hover:bg-zinc-200"
                    >

                      <td className="px-6 py-5">

                        <span className="inline-flex rounded-full bg-zinc-200 px-3 py-1 text-xs font-semibold text-zinc-800">
                          {
                            log.action
                          }
                        </span>

                      </td>


                      <td className="px-6 py-5 text-sm text-zinc-800">
                        {
                          log.orderId ??
                          "—"
                        }
                      </td>


                      <td className="px-6 py-5 text-xs text-zinc-600">
                        {log.paymentId ? (
                          <span
                            title={
                              log.paymentId
                            }
                            className="font-mono"
                          >
                            {
                              log.paymentId.slice(
                                0,
                                10
                              )
                            }
                            ...
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>


                      <td className="px-6 py-5 text-sm text-zinc-800">
                        {
                          log.deviceId ??
                          "—"
                        }
                      </td>


                      <td className="max-w-md px-6 py-5">

                        <p
                          title={
                            formatMetadata(
                              log.metadata
                            )
                          }
                          className="max-w-md truncate font-mono text-xs text-zinc-600"
                        >
                          {
                            formatMetadata(
                              log.metadata
                            )
                          }
                        </p>

                      </td>


                      <td className="whitespace-nowrap px-6 py-5 text-sm text-zinc-600">
                        {
                          formatDate(
                            log.createdAt
                          )
                        }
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
  );
}