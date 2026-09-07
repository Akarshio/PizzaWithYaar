"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  getOutlets,
  type Outlet,
} from "@/lib/api";

const SELECTED_OUTLET_KEY =
  "pwy_selected_outlet";

const ADMIN_USER_KEY =
  "pwy_admin_user";

type AdminRole =
  | "owner"
  | "manager";

interface StoredAdminUser {
  id?: string;
  _id?: string;
  name?: string;
  email?: string;
  role?: AdminRole;
  outletId?: string | null;
}

interface AdminOutletContextValue {
  role: AdminRole | null;
  isOwner: boolean;
  isManager: boolean;
  outlets: Outlet[];
  selectedOutletId: string | null;
  outletId: string | undefined;
  selectedOutlet: Outlet | null;
  loading: boolean;
  error: string | null;
  setSelectedOutletId: (id: string) => void;
  refreshOutlets: () => Promise<void>;
}

const AdminOutletContext =
  createContext<AdminOutletContextValue | null>(
    null
  );

const readStoredUser = (): StoredAdminUser | null => {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const raw = window.sessionStorage.getItem(
      ADMIN_USER_KEY
    );

    if (!raw) {
      return null;
    }

    return JSON.parse(raw) as StoredAdminUser;
  } catch {
    return null;
  }
};

export function AdminOutletProvider({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [role, setRole] = useState<AdminRole | null>(null);
  const [managerOutletId, setManagerOutletId] =
    useState<string | null>(null);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [selectedOutletId, setSelectedOutletState] =
    useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const user = readStoredUser();

    setRole(user?.role ?? null);
    setManagerOutletId(user?.outletId ?? null);

    if (user?.role !== "owner") {
      setOutlets([]);
      setSelectedOutletState(user?.outletId ?? null);
      setLoading(false);
      setError(null);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const data = await getOutlets();
      setOutlets(data);

      const storedSelected =
        window.sessionStorage.getItem(
          SELECTED_OUTLET_KEY
        );

      const usableStored = data.some(
        (outlet) =>
          outlet.active &&
          outlet._id === storedSelected
      )
        ? storedSelected
        : null;

      const firstActive =
        data.find((outlet) => outlet.active)?._id ??
        data[0]?._id ??
        null;

      const nextId =
        usableStored ?? firstActive;

      setSelectedOutletState(nextId);

      if (nextId) {
        window.sessionStorage.setItem(
          SELECTED_OUTLET_KEY,
          nextId
        );
      }
    } catch (loadError) {
      console.error(
        "Admin outlet load error:",
        loadError
      );

      setError(
        loadError instanceof Error
          ? loadError.message
          : "Failed to load outlets"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const setSelectedOutletId = (id: string) => {
    if (!id) {
      return;
    }

    setSelectedOutletState(id);

    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(
        SELECTED_OUTLET_KEY,
        id
      );
    }
  };

  const selectedOutlet = useMemo(
    () =>
      outlets.find(
        (outlet) =>
          outlet._id === selectedOutletId
      ) ?? null,
    [outlets, selectedOutletId]
  );

  const value = useMemo<AdminOutletContextValue>(
    () => ({
      role,
      isOwner: role === "owner",
      isManager: role === "manager",
      outlets,
      selectedOutletId,
      outletId:
        role === "owner"
          ? selectedOutletId ?? undefined
          : managerOutletId ?? undefined,
      selectedOutlet,
      loading,
      error,
      setSelectedOutletId,
      refreshOutlets: load,
    }),
    [
      error,
      loading,
      managerOutletId,
      outlets,
      role,
      selectedOutlet,
      selectedOutletId,
    ]
  );

  return (
    <AdminOutletContext.Provider
      value={value}
    >
      {children}
    </AdminOutletContext.Provider>
  );
}

export function useAdminOutlet() {
  const context = useContext(
    AdminOutletContext
  );

  if (!context) {
    throw new Error(
      "useAdminOutlet must be used inside AdminOutletProvider"
    );
  }

  return context;
}

export function AdminOutletSelector() {
  const {
    isOwner,
    isManager,
    outlets,
    selectedOutletId,
    setSelectedOutletId,
    loading,
    error,
    selectedOutlet,
  } = useAdminOutlet();

  if (isManager) {
    return (
      <div className="rounded-xl border border-zinc-400 bg-white px-4 py-3 shadow-sm">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
          Assigned Outlet
        </p>
        <p className="mt-1 text-sm font-semibold text-zinc-950">
          {selectedOutlet?.name ??
            "Assigned outlet"}
        </p>
      </div>
    );
  }

  if (!isOwner) {
    return null;
  }

  return (
    <div className="rounded-xl border border-zinc-400 bg-white px-4 py-3 shadow-sm">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
            Current Outlet
          </p>
          <select
            value={selectedOutletId ?? ""}
            onChange={(event) =>
              setSelectedOutletId(
                event.target.value
              )
            }
            disabled={loading || outlets.length === 0}
            className="mt-1 w-full min-w-[220px] rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm font-semibold text-zinc-950 outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200 disabled:bg-zinc-200"
          >
            {outlets
              .filter(
                (outlet) => outlet.active
              )
              .map((outlet) => (
                <option
                  key={outlet._id}
                  value={outlet._id}
                >
                  {outlet.code} — {outlet.name}
                </option>
              ))}
          </select>
        </div>
      </div>

      {error && (
        <p className="mt-2 text-xs text-red-900">
          {error}
        </p>
      )}
    </div>
  );
}
