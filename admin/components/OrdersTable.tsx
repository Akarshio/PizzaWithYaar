"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  getOrders,
  getOrderHistory,
  acceptOrder,
  cancelOrder,
  updateOrderStatus,
  type Order,
  type OrderStatus,
} from "@/lib/api";

import { useAdminOutlet } from "./AdminOutletProvider";

type FilterType =
  | "all"
  | "pending"
  | "paid"
  | "completed"
  | "cancelled";

const ORDER_POLL_INTERVAL_MS = 15_000;
const ORDER_ALERT_DURATION_MS = 30_000;
const ORDER_ALERT_REPEAT_INTERVAL_MS = 1000;

const playTone = (
  audioContext: AudioContext,
  frequency: number,
  startTime: number,
  duration: number,
  peakGain: number
): void => {
  const oscillator =
    audioContext.createOscillator();
  const gain =
    audioContext.createGain();

  oscillator.type = "square";
  oscillator.frequency.setValueAtTime(
    frequency,
    startTime
  );

  gain.gain.setValueAtTime(
    0.0001,
    startTime
  );
  gain.gain.exponentialRampToValueAtTime(
    peakGain,
    startTime + 0.015
  );
  gain.gain.exponentialRampToValueAtTime(
    0.0001,
    startTime + duration
  );

  oscillator.connect(gain);
  gain.connect(audioContext.destination);

  oscillator.start(startTime);
  oscillator.stop(startTime + duration);
};

const createAlertBeep = (
  audioContext: AudioContext
): void => {
  const now =
    audioContext.currentTime;

  // Bold two-beep restaurant/POS style alert.
  playTone(
    audioContext,
    1046.5,
    now,
    0.28,
    0.42
  );

  playTone(
    audioContext,
    1318.5,
    now + 0.12,
    0.34,
    0.50
  );
};

const formatDate = (
  value: string
): string => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
};

const paymentClass = (
  status: Order["paymentStatus"]
): string => {
  if (status === "paid") {
    return "bg-emerald-100 text-emerald-700";
  }

  if (status === "failed") {
    return "bg-red-100 text-red-900";
  }

  return "bg-amber-100 text-amber-700";
};

const orderClass = (
  status: Order["orderStatus"]
): string => {
  if (status === "confirmed") {
    return "bg-blue-100 text-blue-700";
  }

  if (status === "completed") {
    return "bg-emerald-100 text-emerald-700";
  }

  if (status === "cancelled") {
    return "bg-red-100 text-red-900";
  }

  return "bg-amber-100 text-amber-700";
};

const getFilterMatch = (
  order: Order,
  filter: FilterType
): boolean => {
  switch (filter) {
    case "pending":
      return (
        order.paymentStatus === "pending" ||
        order.orderStatus === "pending"
      );

    case "paid":
      return (
        order.paymentStatus === "paid"
      );

    case "completed":
      return (
        order.orderStatus === "completed"
      );

    case "cancelled":
      return (
        order.orderStatus === "cancelled"
      );

    case "all":
    default:
      return true;
  }
};

export default function OrdersTable() {
  const { outletId, loading: outletLoading, isOwner } = useAdminOutlet();
  const [
    orders,
    setOrders,
  ] = useState<Order[]>([]);

  const [
    loading,
    setLoading,
  ] = useState(true);

  const [
    error,
    setError,
  ] = useState<string | null>(null);

  const [
    search,
    setSearch,
  ] = useState("");

  const [
    filter,
    setFilter,
  ] = useState<FilterType>("all");

  const [historyDate, setHistoryDate] = useState(() => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    return parts;
  });
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const ordersRequestInFlightRef = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const ordersRequestGenerationRef = useRef(0);
  const loadOrdersRef = useRef<((cursor?: string | null) => Promise<void>) | null>(null);

  const [
    selectedOrder,
    setSelectedOrder,
  ] = useState<Order | null>(null);

  const [
    statusSaving,
    setStatusSaving,
  ] = useState(false);

  const [
    statusError,
    setStatusError,
  ] = useState<string | null>(null);


  // ==========================================================
  // NEW PAID ORDER ALERT
  //
  // Rules:
  // - Initial page load NEVER triggers an alert.
  // - Only a newly visible PAID order triggers the alert.
  // - Pending/UPI/QR orders never trigger the alert.
  // - Alert repeats for up to 30 seconds.
  // - Alert stops immediately when staff/manager changes the
  //   alerted order away from "confirmed".
  // - Uses the supplied custom audio file.
  // - Adds vibration on every alert cycle when supported.
  // ==========================================================

  const knownOrderIdsRef =
    useRef<Set<string>>(
      new Set()
    );

  const alertOrderIdsRef =
    useRef<Set<string>>(
      new Set()
    );

  const alertAudioRef =
    useRef<HTMLAudioElement | null>(
      null
    );

  const alertIntervalRef =
    useRef<ReturnType<typeof setInterval> | null>(
      null
    );

  const alertStopTimeoutRef =
    useRef<ReturnType<typeof setTimeout> | null>(
      null
    );

  const [
    newOrderAlertActive,
    setNewOrderAlertActive,
  ] = useState(false);

  const stopNewOrderAlert = () => {
    if (alertIntervalRef.current) {
      clearInterval(
        alertIntervalRef.current
      );
      alertIntervalRef.current = null;
    }

    if (alertStopTimeoutRef.current) {
      clearTimeout(
        alertStopTimeoutRef.current
      );
      alertStopTimeoutRef.current = null;
    }

    if (alertAudioRef.current) {
      alertAudioRef.current.pause();
      alertAudioRef.current.currentTime = 0;
    }

    alertOrderIdsRef.current.clear();
    setNewOrderAlertActive(false);

    // Best-effort vibration cancel.
    try {
      if (
        typeof navigator !== "undefined" &&
        "vibrate" in navigator
      ) {
        navigator.vibrate(0);
      }
    } catch {
      // Ignore unsupported/blocked vibration.
    }
  };

  const playPaidOrderAlert = async (): Promise<void> => {
    try {
      if (!alertAudioRef.current) {
        alertAudioRef.current =
          new Audio(
            "/sounds/order-alert.mp3"
          );

        alertAudioRef.current.preload =
          "auto";
      }

      const audio =
        alertAudioRef.current;

      audio.pause();
      audio.currentTime = 0;
      audio.volume = 1;

      await audio.play();

      try {
        if (
          typeof navigator !== "undefined" &&
          "vibrate" in navigator
        ) {
          navigator.vibrate([
            300,
            150,
            300,
          ]);
        }
      } catch {
        // Ignore unsupported/blocked vibration.
      }
    } catch (error) {
      console.warn(
        "Unable to play paid order alert:",
        error
      );

      // Still attempt vibration if audio autoplay is blocked.
      try {
        if (
          typeof navigator !== "undefined" &&
          "vibrate" in navigator
        ) {
          navigator.vibrate([
            300,
            150,
            300,
          ]);
        }
      } catch {
        // Ignore unsupported/blocked vibration.
      }
    }
  };

  const startNewOrderAlert = async (
    orderIds: string[]
  ) => {
    if (orderIds.length === 0) {
      return;
    }

    for (const orderId of orderIds) {
      alertOrderIdsRef.current.add(
        orderId
      );
    }

    setNewOrderAlertActive(true);

    await playPaidOrderAlert();

    if (
      !alertIntervalRef.current
    ) {
      alertIntervalRef.current =
        setInterval(() => {
          void playPaidOrderAlert();
        }, 1000);
    }

    if (
      alertStopTimeoutRef.current
    ) {
      clearTimeout(
        alertStopTimeoutRef.current
      );
    }

    alertStopTimeoutRef.current =
      setTimeout(() => {
        stopNewOrderAlert();
      }, ORDER_ALERT_DURATION_MS);
  };

  // ==========================================================
  // LOAD ORDERS
  // ==========================================================

  const loadOrders = (cursor: string | null = null): Promise<void> => {
    const requestedOutlet = outletId;
    const isHistory = filter === "completed" || filter === "cancelled";
    const requestKey = `${requestedOutlet ?? "all"}:${filter}:${historyDate}`;
    const activeRequest = ordersRequestInFlightRef.current;
    if (activeRequest) {
      if (activeRequest.key === requestKey) return activeRequest.promise;
      return activeRequest.promise
        .catch(() => undefined)
        .then(() => loadOrdersRef.current?.(null) ?? Promise.resolve());
    }
    if (outletLoading) return Promise.resolve();

    const generation = ++ordersRequestGenerationRef.current;
    if (orders.length === 0 || cursor) setLoading(true);
    else setLoading(false);
    setError(null);

    const request = (async () => {
      try {
        if (isHistory) {
          const page = await getOrderHistory({
            outletId: requestedOutlet,
            status: filter as "completed" | "cancelled",
            date: historyDate,
            cursor,
            limit: 25,
          });
          if (generation !== ordersRequestGenerationRef.current || requestedOutlet !== outletId) return;
          setOrders((current) => cursor ? [...current, ...page.items] : page.items);
          setHistoryCursor(page.nextCursor);
          setHistoryHasMore(page.hasMore);
        } else {
          const data = await getOrders(requestedOutlet);
          if (generation !== ordersRequestGenerationRef.current || requestedOutlet !== outletId) return;
          setOrders(data);
          setHistoryCursor(null);
          setHistoryHasMore(false);
          if (knownOrderIdsRef.current.size === 0) {
            knownOrderIdsRef.current = new Set(data.map((order) => order._id));
          }
        }
      } catch (error) {
        if (generation === ordersRequestGenerationRef.current) {
          console.error("Orders load error:", error);
          setError(error instanceof Error ? error.message : "Failed to load orders");
        }
      } finally {
        if (generation === ordersRequestGenerationRef.current) setLoading(false);
      }
    })();

    const trackedPromise = request.finally(() => {
      if (ordersRequestInFlightRef.current?.promise === trackedPromise) {
        ordersRequestInFlightRef.current = null;
      }
    });
    ordersRequestInFlightRef.current = { key: requestKey, promise: trackedPromise };
    return trackedPromise;
  };
  loadOrdersRef.current = loadOrders;

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    ordersRequestGenerationRef.current += 1;
    setOrders([]);
    setHistoryCursor(null);
    setHistoryHasMore(false);

    const run = async () => {
      await loadOrders();
      if (!disposed && filter !== "completed" && filter !== "cancelled") {
        timer = setTimeout(() => { void run(); }, ORDER_POLL_INTERVAL_MS);
      }
    };

    void run();
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      ordersRequestGenerationRef.current += 1;
      stopNewOrderAlert();
    };
  }, [outletId, outletLoading, filter, historyDate]);


  useEffect(() => {
    const unlockAudio = () => {
      try {
        if (!alertAudioRef.current) {
          alertAudioRef.current =
            new Audio(
              "/sounds/order-alert.mp3"
            );

          alertAudioRef.current.preload =
            "auto";
        }
      } catch {
        // Ignore browser audio initialization errors.
      }
    };

    window.addEventListener(
      "pointerdown",
      unlockAudio,
      { once: true }
    );

    return () => {
      window.removeEventListener(
        "pointerdown",
        unlockAudio
      );
    };
  }, []);


  const handleAcceptOrder = async (): Promise<void> => {
    if (!selectedOrder) return;

    try {
      setStatusSaving(true);
      setStatusError(null);

      const updatedOrder = await acceptOrder(
        selectedOrder.orderId,
        outletId,
      );

      setSelectedOrder(updatedOrder);
      setOrders((current) =>
        current.map((order) =>
          order._id === updatedOrder._id ? updatedOrder : order,
        ),
      );

      alertOrderIdsRef.current.delete(updatedOrder._id);
      if (
        alertOrderIdsRef.current.size === 0
      ) {
        stopNewOrderAlert();
      }
    } catch (error) {
      setStatusError(
        error instanceof Error
          ? error.message
          : "Failed to accept order",
      );
    } finally {
      setStatusSaving(false);
    }
  };

  const handleCancelOrder = async (): Promise<void> => {
    if (!selectedOrder || !isOwner || !outletId) return;

    if (!window.confirm(`Cancel order ${selectedOrder.orderId}?`)) {
      return;
    }

    try {
      setStatusSaving(true);
      setStatusError(null);

      const updatedOrder = await cancelOrder(
        selectedOrder.orderId,
        outletId,
        "Cancelled by owner",
      );

      setSelectedOrder(updatedOrder);
      setOrders((current) =>
        current.map((order) =>
          order._id === updatedOrder._id ? updatedOrder : order,
        ),
      );

      alertOrderIdsRef.current.delete(updatedOrder._id);
      if (
        alertOrderIdsRef.current.size === 0
      ) {
        stopNewOrderAlert();
      }
    } catch (error) {
      setStatusError(
        error instanceof Error
          ? error.message
          : "Failed to cancel order",
      );
    } finally {
      setStatusSaving(false);
    }
  };

  // ==========================================================
  // UPDATE ORDER STATUS
  // ==========================================================

  const handleStatusChange =
    async (
      status: OrderStatus
    ): Promise<void> => {

      if (!selectedOrder) {
        return;
      }

      try {
        setStatusSaving(true);
        setStatusError(null);

        const updatedOrder =
          await updateOrderStatus(
            selectedOrder.orderId,
            status,
            outletId
          );

        setSelectedOrder(
          updatedOrder
        );

        if (
          (
            updatedOrder.orderStatus !== "confirmed" ||
            updatedOrder.paymentStatus !== "paid"
          ) &&
          alertOrderIdsRef.current.has(
            updatedOrder._id
          )
        ) {
          alertOrderIdsRef.current.delete(
            updatedOrder._id
          );

          if (
            alertOrderIdsRef.current.size === 0
          ) {
            stopNewOrderAlert();
          }
        }

        setOrders(
          (currentOrders) =>
            currentOrders.map(
              (order) =>
                order._id ===
                updatedOrder._id
                  ? updatedOrder
                  : order
            )
        );

      } catch (error) {

        console.error(
          "Order status update failed:",
          error
        );

        setStatusError(
          error instanceof Error
            ? error.message
            : "Failed to update order status"
        );

      } finally {
        setStatusSaving(false);
      }
    };


  // ==========================================================
  // FILTER
  // ==========================================================

  const filteredOrders =
    useMemo(() => {

      const normalizedSearch =
        search
          .trim()
          .toLowerCase();

      return orders.filter(
        (order) => {

          const matchesFilter =
            getFilterMatch(
              order,
              filter
            );

          if (!matchesFilter) {
            return false;
          }

          if (
            !normalizedSearch
          ) {
            return true;
          }

          return order.orderId
            .toLowerCase()
            .includes(
              normalizedSearch
            );
        }
      );

    }, [
      orders,
      search,
      filter,
    ]);


  // ==========================================================
  // LOADING
  // ==========================================================

  if (loading) {
    return (
      <div className="rounded-2xl border border-zinc-400 bg-white p-8 text-center text-zinc-600">
        Loading orders...
      </div>
    );
  }


  // ==========================================================
  // ERROR
  // ==========================================================

  if (error) {
    return (
      <div className="rounded-2xl border border-red-300 bg-red-100 p-6">

        <p className="font-semibold text-red-900">
          Failed to load orders
        </p>

        <p className="mt-1 text-sm text-red-900">
          {error}
        </p>

        <button
          type="button"
          onClick={() => {
            void loadOrders();
          }}
          className="mt-4 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
        >
          Retry
        </button>

      </div>
    );
  }


  return (
    <>
      {newOrderAlertActive && (
        <div
          className="mb-5 rounded-2xl border border-red-300 bg-red-100 px-5 py-4 shadow-sm"
          role="alert"
          aria-live="assertive"
        >
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-bold text-red-900">
                🔔 New order received
              </p>
              <p className="mt-1 text-sm text-red-900">
                Alert will stop when the new order is confirmed, or automatically after 30 seconds.
              </p>
            </div>

            <button
              type="button"
              onClick={stopNewOrderAlert}
              className="rounded-xl border border-red-300 bg-white px-3 py-2 text-sm font-semibold text-red-900 hover:bg-red-100"
            >
              Stop Alert
            </button>
          </div>
        </div>
      )}

      {/* =====================================================
          SEARCH + FILTERS
      ====================================================== */}

      <div className="space-y-5">

        <div className="rounded-2xl border border-zinc-400 bg-white p-5 shadow-sm">

          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">

            <div className="flex-1">

              <label
                htmlFor="order-search"
                className="mb-2 block text-sm font-medium text-zinc-800"
              >
                Search order
              </label>

              <input
                id="order-search"
                type="text"
                value={search}
                onChange={(event) => {
                  setSearch(
                    event.target.value
                  );
                }}
                placeholder="Search by Order ID..."
                className="w-full rounded-xl border border-zinc-400 bg-white px-4 py-3 text-sm text-zinc-950 outline-none transition focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
              />

            </div>


            <div className="flex flex-wrap gap-2 lg:pt-7">

              {(
                [
                  ["all", "All"],
                  ["pending", "Pending"],
                  ["paid", "Paid"],
                  ["completed", "Completed"],
                  ["cancelled", "Cancelled"],
                ] as [
                  FilterType,
                  string
                ][]
              ).map(
                ([value, label]) => (

                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setFilter(value);
                    }}
                    className={[
                      "rounded-xl px-4 py-2.5 text-sm font-semibold transition",
                      filter === value
                        ? "bg-pink-700 text-white"
                        : "border border-zinc-400 bg-white text-zinc-800 hover:bg-zinc-200",
                    ].join(" ")}
                  >
                    {label}
                  </button>

                )
              )}


              <button
                type="button"
                onClick={() => {
                  void loadOrders();
                }}
                className="rounded-xl border border-zinc-400 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800 hover:bg-zinc-200"
              >
                Refresh
              </button>

            </div>

          </div>


          {(filter === "completed" || filter === "cancelled") && (
            <div className="mt-4 max-w-xs">
              <label htmlFor="orders-history-date" className="mb-1 block text-xs font-semibold text-zinc-600">History date (India)</label>
              <input
                id="orders-history-date"
                type="date"
                value={historyDate}
                onChange={(event) => setHistoryDate(event.target.value)}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          <div className="mt-4 flex items-center justify-between text-sm text-zinc-600">

            <span>
              Showing{" "}
              <span className="font-semibold text-zinc-900">
                {filteredOrders.length}
              </span>{" "}
              {filter === "completed" || filter === "cancelled" ? "orders on this history page" : "live/today orders"}
            </span>


            {(search ||
              filter !== "all") && (

              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                }}
                className="font-semibold text-pink-700 hover:text-pink-800"
              >
                Clear filters
              </button>

            )}

          </div>

        </div>


        {/* =====================================================
            ORDERS TABLE
        ====================================================== */}

        <div className="overflow-hidden rounded-2xl border border-zinc-400 bg-white shadow-sm">

          <div className="flex items-center justify-between border-b border-zinc-400 px-6 py-5">

            <div>

              <h2 className="text-lg font-bold text-zinc-950">
                Orders
              </h2>

              <p className="mt-1 text-sm text-zinc-600">
                Click an order to view full details.
              </p>

            </div>

          </div>


          {filteredOrders.length === 0 ? (

            <div className="p-10 text-center">

              <p className="font-semibold text-zinc-900">
                No matching orders
              </p>

              <p className="mt-1 text-sm text-zinc-600">
                Try another search or filter.
              </p>

            </div>

          ) : (

            <div className="overflow-x-auto">

              <table className="w-full min-w-[1050px] text-left">

                <thead className="bg-zinc-200">

                  <tr>

                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                      Order
                    </th>

                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                      Items
                    </th>

                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                      Total
                    </th>

                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                      Payment
                    </th>

                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                      Status
                    </th>

                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                      Created
                    </th>

                  </tr>

                </thead>


                <tbody className="divide-y divide-zinc-100">

                  {filteredOrders.map(
                    (order) => (

                      <tr
                        key={order._id}
                        onClick={() => {
                          setStatusError(null);
                          setSelectedOrder(
                            order
                          );
                        }}
                        className="cursor-pointer transition hover:bg-zinc-200"
                      >

                        <td className="px-6 py-5">

                          <p className="font-semibold text-zinc-950">
                            {order.orderId}
                          </p>

                        </td>


                        <td className="px-6 py-5">

                          <div className="max-w-sm space-y-1">

                            {order.items.map(
                              (
                                item,
                                index
                              ) => (

                                <p
                                  key={`${order._id}-${index}`}
                                  className="text-sm text-zinc-800"
                                >
                                  {item.quantity}×{" "}
                                  {item.name}{" "}
                                  <span className="text-zinc-500">
                                    (
                                    {
                                      item.variant
                                    }
                                    )
                                  </span>
                                </p>

                              )
                            )}

                          </div>

                        </td>


                        <td className="px-6 py-5">

                          <p className="font-bold text-zinc-950">
                            ₹
                            {order.total.toLocaleString(
                              "en-IN"
                            )}
                          </p>

                          {order.discount >
                            0 && (

                            <p className="text-xs text-emerald-600">
                              ₹
                              {
                                order.discount
                              }{" "}
                              discount
                            </p>

                          )}

                        </td>


                        <td className="px-6 py-5">

                          <div className="space-y-2">

                            <p className="text-sm font-medium uppercase text-zinc-800">

                              {order.paymentMethod ===
                              "upi"
                                ? "Online"
                                : order.paymentMethod}

                            </p>

                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${paymentClass(
                                order.paymentStatus
                              )}`}
                            >
                              {
                                order.paymentStatus
                              }
                            </span>

                          </div>

                        </td>


                        <td className="px-6 py-5">

                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${orderClass(
                              order.orderStatus
                            )}`}
                          >
                            {
                              order.orderStatus
                            }
                          </span>

                        </td>


                        <td className="whitespace-nowrap px-6 py-5 text-sm text-zinc-600">
                          {formatDate(
                            order.createdAt
                          )}
                        </td>

                      </tr>

                    )
                  )}

                </tbody>

              </table>

            </div>

          )}

        </div>

        {(filter === "completed" || filter === "cancelled") && historyHasMore && (
          <div className="flex justify-center">
            <button
              type="button"
              disabled={historyLoadingMore || !historyCursor}
              onClick={async () => {
                if (!historyCursor || historyLoadingMore) return;
                setHistoryLoadingMore(true);
                try { await loadOrders(historyCursor); }
                finally { setHistoryLoadingMore(false); }
              }}
              className="rounded-xl border border-zinc-300 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-800 disabled:opacity-50"
            >
              {historyLoadingMore ? "Loading…" : "Load more history"}
            </button>
          </div>
        )}

      </div>


      {/* =====================================================
          ORDER DETAILS DRAWER
      ====================================================== */}

      {selectedOrder && (

        <div className="fixed inset-0 z-50">

          {/* BACKDROP */}

          <button
            type="button"
            aria-label="Close order details"
            onClick={() => {
              setSelectedOrder(
                null
              );
              setStatusError(
                null
              );
            }}
            className="absolute inset-0 cursor-default bg-black/40"
          />


          {/* DRAWER */}

          <aside className="absolute right-0 top-0 h-full w-full max-w-xl overflow-y-auto bg-white shadow-2xl">

            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-400 bg-white px-6 py-5">

              <div>

                <p className="text-xs font-semibold uppercase tracking-wide text-pink-700">
                  Order Details
                </p>

                <h3 className="mt-1 text-xl font-bold text-zinc-950">
                  {selectedOrder.orderId}
                </h3>

              </div>


              <button
                type="button"
                onClick={() => {
                  setSelectedOrder(
                    null
                  );
                  setStatusError(
                    null
                  );
                }}
                className="rounded-xl border border-zinc-400 px-3 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-200"
              >
                Close
              </button>

            </div>


            <div className="space-y-6 p-6">

              {/* =================================================
                  PAYMENT + ORDER STATUS
              ================================================== */}

              <div className="grid grid-cols-2 gap-4">

                <div className="rounded-2xl border border-zinc-400 p-4">

                  <p className="text-xs font-medium uppercase text-zinc-600">
                    Payment
                  </p>

                  <p className="mt-2 text-sm font-bold uppercase text-zinc-950">

                    {selectedOrder.paymentMethod ===
                    "upi"
                      ? "Online"
                      : selectedOrder.paymentMethod}

                  </p>

                  <span
                    className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${paymentClass(
                      selectedOrder.paymentStatus
                    )}`}
                  >
                    {
                      selectedOrder.paymentStatus
                    }
                  </span>

                </div>


                {/* ORDER STATUS */}

                <div className="rounded-2xl border border-zinc-400 p-4">

                  <p className="text-xs font-medium uppercase text-zinc-600">
                    Order Status
                  </p>


                  <p className="mt-3 rounded-xl border border-zinc-300 bg-zinc-50 px-3 py-2.5 text-sm font-semibold capitalize text-zinc-950">
                    {selectedOrder.orderStatus.replace("_", " ")}
                  </p>

                  {selectedOrder.orderStatus === "pending" || selectedOrder.orderStatus === "confirmed" ? (
                    <button
                      type="button"
                      disabled={statusSaving}
                      onClick={() => void handleAcceptOrder()}
                      className="mt-3 w-full rounded-xl bg-pink-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-60"
                    >
                      ACCEPT ORDER
                    </button>
                  ) : null}

                  {selectedOrder.orderStatus === "preparing" ? (
                    <button
                      type="button"
                      disabled={statusSaving}
                      onClick={() => void handleStatusChange("ready")}
                      className="mt-3 w-full rounded-xl border border-zinc-400 bg-white px-4 py-3 text-sm font-bold text-zinc-950 disabled:opacity-60"
                    >
                      MARK AS READY
                    </button>
                  ) : null}

                  {selectedOrder.orderStatus === "ready" ? (
                    <button
                      type="button"
                      disabled={statusSaving}
                      onClick={() => void handleStatusChange("delivery")}
                      className="mt-3 w-full rounded-xl border border-zinc-400 bg-white px-4 py-3 text-sm font-bold text-zinc-950 disabled:opacity-60"
                    >
                      OUT FOR DELIVERY
                    </button>
                  ) : null}

                  {selectedOrder.orderStatus === "delivery" ? (
                    <button
                      type="button"
                      disabled={statusSaving}
                      onClick={() => void handleStatusChange("completed")}
                      className="mt-3 w-full rounded-xl border border-zinc-400 bg-white px-4 py-3 text-sm font-bold text-zinc-950 disabled:opacity-60"
                    >
                      MARK COMPLETED
                    </button>
                  ) : null}

                  {isOwner &&
                  selectedOrder.orderStatus !== "completed" &&
                  selectedOrder.orderStatus !== "cancelled" ? (
                    <button
                      type="button"
                      disabled={statusSaving}
                      onClick={() => void handleCancelOrder()}
                      className="mt-3 w-full rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-bold text-red-800 disabled:opacity-60"
                    >
                      CANCEL ORDER (OWNER)
                    </button>
                  ) : null}

                  {statusSaving && (
                    <p className="mt-2 text-xs text-zinc-600">
                      Saving status...
                    </p>
                  )}


                  {statusError && (
                    <p className="mt-2 text-xs text-red-900">
                      {statusError}
                    </p>
                  )}

                </div>

              </div>


              {/* =================================================
                  ITEMS
              ================================================== */}

              <section>

                <h4 className="text-sm font-bold uppercase tracking-wide text-zinc-600">
                  Items
                </h4>


                <div className="mt-3 overflow-hidden rounded-2xl border border-zinc-400">

                  {selectedOrder.items.map(
                    (
                      item,
                      index
                    ) => (

                      <div
                        key={`${selectedOrder._id}-detail-${index}`}
                        className="border-b border-zinc-100 p-4 last:border-b-0"
                      >

                        <div className="flex items-start justify-between gap-4">

                          <div>

                            <p className="font-semibold text-zinc-950">
                              {item.quantity}×{" "}
                              {item.name}
                            </p>

                            <p className="mt-1 text-sm text-zinc-600">
                              Variant:{" "}
                              {item.variant}
                            </p>


                            {item.addons.length >
                              0 && (

                              <div className="mt-2 space-y-1">

                                {item.addons.map(
                                  (addon) => (

                                    <p
                                      key={
                                        addon.addonId
                                      }
                                      className="text-sm text-zinc-700"
                                    >
                                      +{" "}
                                      {
                                        addon.name
                                      }{" "}
                                      ×{" "}
                                      {
                                        addon.quantity
                                      }
                                    </p>

                                  )
                                )}

                              </div>

                            )}

                          </div>


                          <p className="whitespace-nowrap font-semibold text-zinc-950">
                            ₹
                            {item.itemTotal.toLocaleString(
                              "en-IN"
                            )}
                          </p>

                        </div>

                      </div>

                    )
                  )}

                </div>

              </section>


              {/* =================================================
                  BILL SUMMARY
              ================================================== */}

              <section>

                <h4 className="text-sm font-bold uppercase tracking-wide text-zinc-600">
                  Bill Summary
                </h4>


                <div className="mt-3 space-y-3 rounded-2xl border border-zinc-400 p-5">

                  <div className="flex justify-between text-sm">

                    <span className="text-zinc-600">
                      Subtotal
                    </span>

                    <span className="font-medium text-zinc-950">
                      ₹
                      {selectedOrder.subtotal.toLocaleString(
                        "en-IN"
                      )}
                    </span>

                  </div>


                  {selectedOrder.offer && (

                    <div className="flex justify-between text-sm">

                      <span className="text-zinc-600">
                        Offer
                      </span>

                      <span className="font-medium text-emerald-600">
                        {
                          selectedOrder
                            .offer
                            .name
                        }
                      </span>

                    </div>

                  )}


                  {selectedOrder.discount >
                    0 && (

                    <div className="flex justify-between text-sm">

                      <span className="text-zinc-600">
                        Discount
                      </span>

                      <span className="font-medium text-emerald-600">
                        -₹
                        {selectedOrder.discount.toLocaleString(
                          "en-IN"
                        )}
                      </span>

                    </div>

                  )}


                  <div className="border-t border-zinc-400 pt-3">

                    <div className="flex justify-between">

                      <span className="font-bold text-zinc-950">
                        Total
                      </span>

                      <span className="text-xl font-bold text-zinc-950">
                        ₹
                        {selectedOrder.total.toLocaleString(
                          "en-IN"
                        )}
                      </span>

                    </div>

                  </div>

                </div>

              </section>


              {/* =================================================
                  TIMING
              ================================================== */}

              <section>

                <h4 className="text-sm font-bold uppercase tracking-wide text-zinc-600">
                  Timing
                </h4>


                <div className="mt-3 rounded-2xl border border-zinc-400 p-5">

                  <div className="flex justify-between text-sm">

                    <span className="text-zinc-600">
                      Created
                    </span>

                    <span className="font-medium text-zinc-950">
                      {formatDate(
                        selectedOrder.createdAt
                      )}
                    </span>

                  </div>


                  <div className="mt-3 flex justify-between text-sm">

                    <span className="text-zinc-600">
                      Updated
                    </span>

                    <span className="font-medium text-zinc-950">
                      {formatDate(
                        selectedOrder.updatedAt
                      )}
                    </span>

                  </div>

                </div>

              </section>

            </div>

          </aside>

        </div>

      )}

    </>
  );
}