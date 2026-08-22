"use client";

import Link from "next/link";

import {
  useEffect,
  useState,
} from "react";

import {
  usePathname,
  useRouter,
} from "next/navigation";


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
// STORAGE KEYS
// ============================================================

const ADMIN_SESSION_KEY =
  "pwy_admin_session";


const ADMIN_USER_KEY =
  "pwy_admin_user";


// ============================================================
// NAVIGATION
// ============================================================

const navigation = [
  {
    label: "Dashboard",
    href: "/admin",
  },

  {
    label: "Orders",
    href: "/admin/orders",
  },

  {
    label: "Menu",
    href: "/admin/menu",
  },

  {
    label: "Offers",
    href: "/admin/offers",
  },

  {
    label: "Sales",
    href: "/admin/sales",

    ownerOnly: true,
  },

  {
    label: "Outlets",
    href: "/admin/outlets",

    ownerOnly: true,
  },

  {
    label: "Users",
    href: "/admin/users",

    ownerOnly: true,
  },

  {
    label: "Audit Logs",
    href: "/admin/audit",

    ownerOnly: true,
  },

  {
    label: "Counter Staff",
    href: "/admin/counter",

    ownerOnly: true,
  },
];


// ============================================================
// SIDEBAR
// ============================================================

export default function Sidebar() {

  const pathname =
    usePathname();


  const router =
    useRouter();


  const [
    role,
    setRole,
  ] = useState<AdminRole | null>(
    null
  );


  const [
    loggingOut,
    setLoggingOut,
  ] = useState(false);


  // ==========================================================
  // LOAD CURRENT TAB USER
  // ==========================================================

  useEffect(() => {

    try {

      const storedUser =
        sessionStorage.getItem(
          ADMIN_USER_KEY
        );


      if (!storedUser) {

        return;

      }


      const user =
        JSON.parse(
          storedUser
        ) as StoredAdminUser;


      if (
        user.role === "owner" ||
        user.role === "manager"
      ) {

        setRole(
          user.role
        );

      }

    } catch (error) {

      console.error(
        "Failed to read admin session user:",
        error
      );

    }

  }, []);


  // ==========================================================
  // LOGOUT CURRENT TAB ONLY
  // ==========================================================

  const logout =
    async () => {

      if (loggingOut) {

        return;

      }


      try {

        setLoggingOut(true);


        const sessionId =
          sessionStorage.getItem(
            ADMIN_SESSION_KEY
          );


        await fetch(
          "/api/auth/logout",
          {
            method: "POST",

            headers: sessionId
              ? {
                  "X-Admin-Session":
                    sessionId,
                }
              : undefined,
          }
        );


      } catch (error) {

        console.error(
          "Logout error:",
          error
        );


      } finally {

        // ====================================================
        // CLEAR ONLY CURRENT TAB
        // ====================================================

        sessionStorage.removeItem(
          ADMIN_SESSION_KEY
        );


        sessionStorage.removeItem(
          ADMIN_USER_KEY
        );


        router.replace(
          "/login"
        );


        router.refresh();

      }

    };


  // ==========================================================
  // ROLE-BASED NAVIGATION
  //
  // OWNER:
  // Dashboard
  // Orders
  // Menu
  // Offers
  // Sales
  // Users
  // Audit Logs
  // Counter Staff
  //
  // MANAGER:
  // Dashboard
  // Orders
  // Menu
  // Offers
  //
  // Backend still remains the real security layer.
  // ==========================================================

  const visibleNavigation =
    role === "owner"
      ? navigation
      : navigation.filter(
          (item) =>
            item.href ===
              "/admin" ||
            item.href.startsWith(
              "/admin/orders"
            ) ||
            item.href.startsWith(
              "/admin/menu"
            ) ||
            item.href.startsWith(
              "/admin/offers"
            )
        );


  return (
    <aside className="fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-zinc-800 bg-zinc-950">

      {/* ====================================================
          BRAND
      ==================================================== */}

     <div className="border-b border-zinc-800 px-6 py-6">

  <div className="flex items-center gap-3">

    <div className="h-12 w-12 shrink-0">

      <img
        src="/logo.png"
        alt="Pizza With Yaar"
        className="h-full w-full object-contain"
      />

    </div>


    <div>

      <p className="text-xs font-bold tracking-widest text-pink-400">
        PIZZA WITH YAAR
      </p>

      <h2 className="mt-1 text-lg font-bold text-white">
        Admin Panel
      </h2>

    </div>

  </div>

</div>

      {/* ====================================================
          NAVIGATION
      ==================================================== */}

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-5">

        {visibleNavigation.map(
          (item) => {

            const active =
              item.href ===
              "/admin"
                ? pathname ===
                  "/admin"
                : pathname.startsWith(
                    item.href
                  );


            return (
              <Link
                key={
                  item.href
                }
                href={
                  item.href
                }
                className={[
                  "block rounded-xl px-4 py-3 text-sm font-medium transition",

                  active
                    ? "bg-pink-600 text-white"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-white",
                ].join(" ")}
              >
                {item.label}
              </Link>
            );

          }
        )}

      </nav>


      {/* ====================================================
          LOGOUT
      ==================================================== */}

      <div className="border-t border-zinc-800 p-3">

        <button
          type="button"
          disabled={loggingOut}
          onClick={
            logout
          }
          className="w-full rounded-xl px-4 py-3 text-left text-sm font-medium text-zinc-400 transition hover:bg-zinc-900 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-50"
        >

          {loggingOut
            ? "Logging out..."
            : "Logout"}

        </button>

      </div>

    </aside>
  );
}