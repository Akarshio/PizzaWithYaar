"use client";

import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  getOffers,
  getOrders,
  type Offer,
  type Order,
} from "@/lib/api";

import { useAdminOutlet } from "@/components/AdminOutletProvider";


// ============================================================
// TYPES
// ============================================================

type AdminRole =
  | "owner"
  | "manager";


interface StoredAdminUser {
  id?: string;

  name?: string;

  email?: string;

  role?: AdminRole;
}


// ============================================================
// STORAGE
// ============================================================

const ADMIN_USER_KEY =
  "pwy_admin_user";


// ============================================================
// HELPERS
// ============================================================

const formatCurrency = (
  value: number
): string => {

  return `₹${value.toLocaleString(
    "en-IN"
  )}`;

};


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


const isToday = (
  value: string
): boolean => {

  const date =
    new Date(value);


  const now =
    new Date();


  return (
    date.getFullYear() ===
      now.getFullYear() &&

    date.getMonth() ===
      now.getMonth() &&

    date.getDate() ===
      now.getDate()
  );

};


// ============================================================
// ORDER STATUS
// ============================================================

const getStatusClass = (
  status: Order["orderStatus"]
): string => {

  switch (status) {

    case "confirmed":

      return (
        "bg-blue-100 text-blue-700"
      );


    case "completed":

      return (
        "bg-emerald-100 text-emerald-700"
      );


    case "cancelled":

      return (
        "bg-red-100 text-red-700"
      );


    default:

      return (
        "bg-amber-100 text-amber-700"
      );

  }

};


// ============================================================
// PAYMENT STATUS
// ============================================================

const getPaymentClass = (
  status: Order["paymentStatus"]
): string => {

  switch (status) {

    case "paid":

      return (
        "bg-emerald-100 text-emerald-700"
      );


    case "failed":

      return (
        "bg-red-100 text-red-700"
      );


    default:

      return (
        "bg-amber-100 text-amber-700"
      );

  }

};


// ============================================================
// DASHBOARD
// ============================================================

export default function AdminDashboard() {
  const { outletId, loading: outletLoading } = useAdminOutlet();


  // ==========================================================
  // DATA
  // ==========================================================

  const [
    orders,
    setOrders,
  ] = useState<Order[]>([]);


  const [
    offers,
    setOffers,
  ] = useState<Offer[]>([]);


  // ==========================================================
  // ROLE
  // ==========================================================

  const [
    role,
    setRole,
  ] = useState<AdminRole | null>(
    null
  );


  // ==========================================================
  // LOADING
  // ==========================================================

  const [
    loading,
    setLoading,
  ] = useState(true);


  // ==========================================================
  // ERROR
  // ==========================================================

  const [
    error,
    setError,
  ] = useState<string | null>(
    null
  );


  // ==========================================================
  // OFFERS ERROR
  // ==========================================================

  const [
    offersError,
    setOffersError,
  ] = useState<string | null>(
    null
  );


  // ==========================================================
  // LOAD ROLE FROM CURRENT TAB
  // ==========================================================

  useEffect(() => {

    try {

      const storedUser =
        sessionStorage.getItem(
          ADMIN_USER_KEY
        );


      if (
        !storedUser
      ) {

        return;

      }


      const user =
        JSON.parse(
          storedUser
        ) as StoredAdminUser;


      if (
        user.role ===
          "owner" ||

        user.role ===
          "manager"
      ) {

        setRole(
          user.role
        );

      }

    } catch (error) {

      console.error(
        "Dashboard role load error:",
        error
      );

    }

  }, []);


  // ==========================================================
  // LOAD DASHBOARD
  // ==========================================================

  const loadDashboard =
    async (): Promise<void> => {

      try {

        setLoading(
          true
        );

        setError(
          null
        );


        // ====================================================
        // ORDERS
        // ====================================================

        const ordersData =
          await getOrders(outletId);


        setOrders(
          ordersData
        );


        // ====================================================
        // OFFERS
        //
        // Failure here should NOT break the whole dashboard.
        // ====================================================

        try {

          setOffersError(
            null
          );


          const offersData =
            await getOffers(outletId);


          setOffers(
            offersData
          );

        } catch (offerError) {

          console.error(
            "Dashboard offers error:",
            offerError
          );


          setOffers(
            []
          );


          setOffersError(
            offerError instanceof Error
              ? offerError.message
              : "Failed to load offers"
          );

        }

      } catch (error) {

        console.error(
          "Dashboard orders error:",
          error
        );


        setError(
          error instanceof Error
            ? error.message
            : "Failed to load dashboard"
        );

      } finally {

        setLoading(
          false
        );

      }

    };


  // ==========================================================
  // INITIAL LOAD
  // ==========================================================

  useEffect(() => {

    void loadDashboard();

  }, []);


  // ==========================================================
  // TODAY'S ORDERS
  // ==========================================================

  const todayOrders =
    useMemo(() => {

      return orders.filter(
        (order) =>
          isToday(
            order.createdAt
          )
      );

    }, [
      orders,
    ]);


  // ==========================================================
  // TODAY'S REVENUE
  // ==========================================================
  //
  // Only PAID orders are counted.
  //
  // Same definition already used by your sales logic.
  // ==========================================================

  const todayRevenue =
    useMemo(() => {

      return todayOrders

        .filter(
          (order) =>
            order.paymentStatus ===
            "paid"
        )

        .reduce(
          (
            total,
            order
          ) =>
            total +
            order.total,

          0
        );

    }, [
      todayOrders,
    ]);


  // ==========================================================
  // PAID ORDERS
  // ==========================================================

  const paidOrders =
    useMemo(() => {

      return todayOrders.filter(
        (order) =>
          order.paymentStatus ===
          "paid"
      ).length;

    }, [
      todayOrders,
    ]);


  // ==========================================================
  // PENDING ORDERS
  //
  // Order status, NOT payment status.
  // ==========================================================

  const pendingOrders =
    useMemo(() => {

      return todayOrders.filter(
        (order) =>
          order.orderStatus ===
          "pending"
      ).length;

    }, [
      todayOrders,
    ]);


  // ==========================================================
  // AVERAGE ORDER VALUE
  // ==========================================================

  const averageOrderValue =
    useMemo(() => {

      if (
        paidOrders ===
        0
      ) {

        return 0;

      }


      return (
        todayRevenue /
        paidOrders
      );

    }, [
      todayRevenue,
      paidOrders,
    ]);


  // ==========================================================
  // ACTIVE OFFERS
  //
  // active = true
  // startAt <= now
  // endAt >= now
  // ==========================================================

  const activeOffers =
    useMemo(() => {

      const now =
        new Date();


      return offers.filter(
        (offer) => {

          const startAt =
            new Date(
              offer.startAt
            );

          const endAt =
            new Date(
              offer.endAt
            );


          return (
            offer.active ===
              true &&

            startAt <= now &&

            endAt >= now
          );

        }
      );

    }, [
      offers,
    ]);


  // ==========================================================
  // RECENT ORDERS
  // ==========================================================

  const recentOrders =
    useMemo(() => {

      return [
        ...orders,
      ]

        .sort(
          (
            first,
            second
          ) =>

            new Date(
              second.createdAt
            ).getTime() -

            new Date(
              first.createdAt
            ).getTime()
        )

        .slice(
          0,
          8
        );

    }, [
      orders,
    ]);


  // ==========================================================
  // LOADING
  // ==========================================================

  if (
    loading
  ) {

    return (
      <div className="flex min-h-[70vh] items-center justify-center">

        <div className="text-center">

          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-zinc-200 border-t-pink-600" />

          <p className="mt-4 text-sm text-zinc-500">
            Loading dashboard...
          </p>

        </div>

      </div>
    );

  }


  // ==========================================================
  // ERROR
  // ==========================================================

  if (
    error
  ) {

    return (

      <div className="rounded-2xl border border-red-200 bg-red-50 p-6">

        <h2 className="font-bold text-red-700">
          Dashboard failed to load
        </h2>


        <p className="mt-2 text-sm text-red-600">
          {error}
        </p>


        <button
          type="button"
          onClick={() => {

            void loadDashboard();

          }}
          className="mt-4 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
        >
          Retry
        </button>

      </div>

    );

  }


  return (

    <div className="space-y-8 pwy-ui-polished-page">


      {/* ====================================================
          HEADER
      ==================================================== */}

      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">

        <div>

          <p className="text-sm font-semibold text-pink-600">
            OVERVIEW
          </p>


          <h1 className="mt-1 text-3xl font-bold text-zinc-900">
            Dashboard
          </h1>


          <p className="mt-2 text-zinc-500">

            {role === "manager"
              ? "Pizza With Yaar operational overview."
              : "Pizza With Yaar business overview."}

          </p>

        </div>


        <button
          type="button"
          onClick={() => {

            void loadDashboard();

          }}
          className="self-start rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 shadow-sm hover:bg-zinc-50 md:self-auto"
        >
          Refresh
        </button>

      </div>


      {/* ====================================================
          OWNER STATS
      ==================================================== */}

      {role === "owner" && (

        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">


          {/* TODAY'S ORDERS */}

          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">

            <p className="text-sm font-medium text-zinc-500">
              Today's Orders
            </p>


            <p className="mt-3 text-3xl font-bold text-zinc-900">
              {todayOrders.length}
            </p>


            <p className="mt-2 text-xs text-zinc-400">
              Orders created today
            </p>

          </div>


          {/* TODAY'S REVENUE */}

          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">

            <p className="text-sm font-medium text-zinc-500">
              Today's Revenue
            </p>


            <p className="mt-3 text-3xl font-bold text-zinc-900">
              {formatCurrency(
                todayRevenue
              )}
            </p>


            <p className="mt-2 text-xs text-zinc-400">
              Paid orders only
            </p>

          </div>


          {/* PENDING ORDERS */}

          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">

            <p className="text-sm font-medium text-zinc-500">
              Pending Orders
            </p>


            <p className="mt-3 text-3xl font-bold text-zinc-900">
              {pendingOrders}
            </p>


            <p className="mt-2 text-xs text-zinc-400">
              Orders awaiting completion
            </p>

          </div>


          {/* PAID ORDERS */}

          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">

            <p className="text-sm font-medium text-zinc-500">
              Paid Orders
            </p>


            <p className="mt-3 text-3xl font-bold text-zinc-900">
              {paidOrders}
            </p>


            <p className="mt-2 text-xs text-zinc-400">
              Today's successfully paid orders
            </p>

          </div>


          {/* AVERAGE ORDER VALUE */}

          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">

            <p className="text-sm font-medium text-zinc-500">
              Average Order Value
            </p>


            <p className="mt-3 text-3xl font-bold text-zinc-900">
              {formatCurrency(
                averageOrderValue
              )}
            </p>


            <p className="mt-2 text-xs text-zinc-400">
              Revenue ÷ paid orders
            </p>

          </div>


          {/* ACTIVE OFFERS */}

          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">

            <p className="text-sm font-medium text-zinc-500">
              Active Offers
            </p>


            <p className="mt-3 text-3xl font-bold text-zinc-900">

              {offersError
                ? "—"
                : activeOffers.length}

            </p>


            <p className="mt-2 text-xs text-zinc-400">

              {offersError
                ? "Unable to load offers"
                : "Currently active offers"}

            </p>

          </div>

        </div>

      )}


      {/* ====================================================
          MANAGER STATS
      //
      // No revenue or AOV.
      // ==================================================== */}

      {role === "manager" && (

        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">


          {/* TODAY'S ORDERS */}

          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">

            <p className="text-sm font-medium text-zinc-500">
              Today's Orders
            </p>


            <p className="mt-3 text-3xl font-bold text-zinc-900">
              {todayOrders.length}
            </p>


            <p className="mt-2 text-xs text-zinc-400">
              Orders created today
            </p>

          </div>


          {/* PENDING ORDERS */}

          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">

            <p className="text-sm font-medium text-zinc-500">
              Pending Orders
            </p>


            <p className="mt-3 text-3xl font-bold text-zinc-900">
              {pendingOrders}
            </p>


            <p className="mt-2 text-xs text-zinc-400">
              Orders awaiting completion
            </p>

          </div>


          {/* PAID ORDERS */}

          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">

            <p className="text-sm font-medium text-zinc-500">
              Paid Orders
            </p>


            <p className="mt-3 text-3xl font-bold text-zinc-900">
              {paidOrders}
            </p>


            <p className="mt-2 text-xs text-zinc-400">
              Today's successfully paid orders
            </p>

          </div>


          {/* ACTIVE OFFERS */}

          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">

            <p className="text-sm font-medium text-zinc-500">
              Active Offers
            </p>


            <p className="mt-3 text-3xl font-bold text-zinc-900">

              {offersError
                ? "—"
                : activeOffers.length}

            </p>


            <p className="mt-2 text-xs text-zinc-400">

              {offersError
                ? "Unable to load offers"
                : "Currently active offers"}

            </p>

          </div>

        </div>

      )}


      {/* ====================================================
          FALLBACK ROLE
      ==================================================== */}

      {!role && (

        <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">

          <p className="text-sm text-zinc-500">
            Loading admin permissions...
          </p>

        </div>

      )}


      {/* ====================================================
          RECENT ORDERS
      ==================================================== */}

      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">


        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-5">

          <div>

            <h2 className="text-lg font-bold text-zinc-900">
              Recent Orders
            </h2>


            <p className="mt-1 text-sm text-zinc-500">
              Latest orders from the database.
            </p>

          </div>


          <p className="text-sm font-medium text-zinc-500">
            {orders.length} total
          </p>

        </div>


        {recentOrders.length === 0 ? (

          <div className="p-10 text-center text-zinc-500">
            No orders found.
          </div>

        ) : (

          <div className="overflow-x-auto">

            <table className="w-full min-w-[850px] text-left">

              <thead className="bg-zinc-50">

                <tr>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Order
                  </th>


                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Total
                  </th>


                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Payment
                  </th>


                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Status
                  </th>


                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Created
                  </th>

                </tr>

              </thead>


              <tbody className="divide-y divide-zinc-100">

                {recentOrders.map(
                  (order) => (

                    <tr
                      key={
                        order._id
                      }
                      className="hover:bg-zinc-50"
                    >

                      <td className="px-6 py-5">

                        <p className="font-semibold text-zinc-900">
                          {order.orderId}
                        </p>

                      </td>


                      <td className="px-6 py-5">

                        <p className="font-bold text-zinc-900">
                          {formatCurrency(
                            order.total
                          )}
                        </p>

                      </td>


                      <td className="px-6 py-5">

                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${getPaymentClass(
                            order.paymentStatus
                          )}`}
                        >
                          {order.paymentStatus}
                        </span>

                      </td>


                      <td className="px-6 py-5">

                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${getStatusClass(
                            order.orderStatus
                          )}`}
                        >
                          {order.orderStatus}
                        </span>

                      </td>


                      <td className="whitespace-nowrap px-6 py-5 text-sm text-zinc-500">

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

    </div>

  );

}