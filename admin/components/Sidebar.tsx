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

type AdminRole =
  | "owner"
  | "manager";

interface StoredAdminUser {
  id?: string;
  _id?: string;
  name?: string;
  email?: string;
  role?: AdminRole;
}

const ADMIN_SESSION_KEY =
  "pwy_admin_session";

const ADMIN_USER_KEY =
  "pwy_admin_user";

interface NavigationItem {
  label: string;
  href: string;
  icon: string;
  ownerOnly?: boolean;
}

interface NavigationGroup {
  group: string;
  items: NavigationItem[];
}

const navigation: NavigationGroup[] = [
  {
    group: "Overview",
    items: [
      {
        label: "Dashboard",
        href: "/admin",
        icon: "⌂",
      },
    ],
  },
  {
    group: "Operations",
    items: [
      {
        label: "Orders",
        href: "/admin/orders",
        icon: "▣",
      },
      {
        label: "Menu",
        href: "/admin/menu",
        icon: "◈",
      },
      {
        label: "Global Product Mapping",
        href: "/admin/global-product-mapping",
        icon: "⌘",
        ownerOnly: true,
      },
      {
        label: "PwyAgent Offers",
        href: "/admin/offers",
        icon: "%",
      },
      {
        label: "Customer Coupons",
        href: "/admin/customer-coupons",
        icon: "◇",
      },
      {
        label: "Phone Number Offers",
        href: "/admin/phone-number-offers",
        icon: "%",
        ownerOnly: true,
      },
      {
        label: "Festivals",
        href: "/admin/festivals",
        icon: "✦",
      },
      {
        label: "Animated Hero",
        href: "/admin/animated-hero",
        icon: "▶",
        ownerOnly: true,
      },
      {
        label: "Featured Collections",
        href: "/admin/featured-collections",
        icon: "✦",
        ownerOnly: true,
      },
    ],
  },
  {
    group: "Notifications",
    items: [
      { label: "Notification Overview", href: "/admin/notifications", icon: "◉" },
      { label: "Campaign Management", href: "/admin/notifications/campaigns", icon: "✉" },
      { label: "Automations", href: "/admin/notifications/automations", icon: "↻" },
      { label: "Feedback & Reviews", href: "/admin/notifications/reviews", icon: "☆" },
      { label: "Notification History", href: "/admin/notifications/history", icon: "◷" },
      { label: "Message Templates", href: "/admin/notifications/templates", icon: "▤" },
    ],
  },
  {
    group: "Business",
    items: [
      {
        label: "Sales",
        href: "/admin/sales",
        icon: "↗",
        ownerOnly: true,
      },
      {
        label: "Outlets",
        href: "/admin/outlets",
        icon: "⌖",
        ownerOnly: true,
      },
      {
        label: "Outlet COD Control",
        href: "/admin/outlet-cod-control",
        icon: "₹",
        ownerOnly: true,
      },
      {
        label: "Users",
        href: "/admin/users",
        icon: "◎",
        ownerOnly: true,
      },
    ],
  },
  {
    group: "System",
    items: [
      {
        label: "Audit Logs",
        href: "/admin/audit",
        icon: "◌",
        ownerOnly: true,
      },
      {
        label: "Counter Staff",
        href: "/admin/counter",
        icon: "▤",
        ownerOnly: true,
      },
    ],
  },
];

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();

  const [
    role,
    setRole,
  ] = useState<AdminRole | null>(null);

  const [
    user,
    setUser,
  ] = useState<StoredAdminUser | null>(null);

  const [
    loggingOut,
    setLoggingOut,
  ] = useState(false);

  useEffect(() => {
    try {
      const storedUser =
        sessionStorage.getItem(
          ADMIN_USER_KEY
        );

      if (!storedUser) {
        return;
      }

      const parsed =
        JSON.parse(
          storedUser
        ) as StoredAdminUser;

      if (
        parsed.role === "owner" ||
        parsed.role === "manager"
      ) {
        setRole(parsed.role);
        setUser(parsed);
      }
    } catch (error) {
      console.error(
        "Failed to read admin session user:",
        error
      );
    }
  }, []);

  const logout = async () => {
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
      sessionStorage.removeItem(
        ADMIN_SESSION_KEY
      );

      sessionStorage.removeItem(
        ADMIN_USER_KEY
      );

      router.replace("/login");
      router.refresh();
    }
  };

  const visibleGroups =
    navigation
      .map((section) => ({
        ...section,
        items: section.items.filter(
          (item) =>
            !item.ownerOnly ||
            role === "owner"
        ),
      }))
      .filter(
        (section) =>
          section.items.length > 0
      );

  const displayName =
    user?.name?.trim() ||
    (role === "owner"
      ? "Owner"
      : "Manager");

  const displayRole =
    role === "owner"
      ? "OWNER · FULL ACCESS"
      : "MANAGER · ASSIGNED ACCESS";

  return (
    <aside className="pwy-admin-sidebar fixed inset-y-0 left-0 z-40 flex w-[272px] flex-col border-r border-[#352444] bg-[#241735] text-[#fffafd]">
      <div className="border-b border-[#3b294a] px-5 py-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#cf1f68] text-xl shadow-[0_8px_24px_rgba(207,31,104,0.22)]">
            🍕
          </div>

          <div className="min-w-0">
            <div className="truncate text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#bba9bd]">
              PIZZA WITH YAAR
            </div>

            <div className="mt-0.5 truncate text-[16px] font-black tracking-tight text-[#fffafd]">
              Admin Console
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-5">
        {visibleGroups.map(
          (section) => (
            <div
              key={section.group}
              className="mb-6"
            >
              <div className="px-3 pb-2 text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#bba9bd]">
                {section.group}
              </div>

              <div className="space-y-1">
                {section.items.map(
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
                        key={item.href}
                        href={item.href}
                        className={[
                          "group flex items-center gap-3 rounded-2xl px-3 py-3 transition-all duration-200",
                          active
                            ? "bg-[#cf1f68] text-white shadow-[0_10px_24px_rgba(207,31,104,0.20)]"
                            : "text-[#dacbdd] hover:bg-[#30203f] hover:text-white",
                        ].join(" ")}
                      >
                        <span
                          className={[
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[15px] font-black",
                            active
                              ? "bg-white/14 text-white"
                              : "bg-[#342443] text-[#bba9bd] group-hover:bg-[#453051] group-hover:text-white",
                          ].join(" ")}
                        >
                          {item.icon}
                        </span>

                        <span className="flex-1 text-[13px] font-bold">
                          {item.label}
                        </span>

                        {active ? (
                          <span className="h-1.5 w-1.5 rounded-full bg-white" />
                        ) : null}
                      </Link>
                    );
                  }
                )}
              </div>
            </div>
          )
        )}
      </div>

      <div className="border-t border-[#3b294a] p-3">
        <div className="mb-3 rounded-2xl bg-[#30203f] p-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#cf1f68] text-sm font-black text-white">
              {displayName
                .slice(0, 1)
                .toUpperCase()}
            </div>

            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-black text-[#fffafd]">
                {displayName}
              </div>

              <div className="truncate text-[10px] font-bold uppercase tracking-wider text-[#bba9bd]">
                {displayRole}
              </div>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={logout}
          disabled={loggingOut}
          className="flex w-full items-center justify-center rounded-2xl border border-[#4a3656] px-4 py-3 text-xs font-extrabold text-[#eadfeb] transition hover:border-[#654d71] hover:bg-[#30203f] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loggingOut
            ? "Signing out..."
            : "Sign out"}
        </button>
      </div>
    </aside>
  );
}

