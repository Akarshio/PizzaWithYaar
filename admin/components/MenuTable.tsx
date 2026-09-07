"use client";

import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  getAdminMenu,
  toggleMenuItem,
  type MenuItem,
} from "@/lib/api";

import MenuItemForm from "./MenuItemForm";
import { useAdminOutlet } from "./AdminOutletProvider";


export default function MenuTable() {
  const { outletId, isOwner, loading: outletLoading } = useAdminOutlet();
  const [menu, setMenu] =
    useState<MenuItem[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState<string | null>(null);

  const [search, setSearch] =
    useState("");

  const [category, setCategory] =
    useState("all");

  const [statusSaving, setStatusSaving] =
    useState<string | null>(null);

  const [showForm, setShowForm] =
    useState(false);

  const [editingItem, setEditingItem] =
    useState<MenuItem | null>(null);


  // ==========================================================
  // LOAD MENU
  // ==========================================================

  const loadMenu =
    async (): Promise<void> => {
      try {
        setLoading(true);
        setError(null);

        const data =
          await getAdminMenu(outletId);

        setMenu(data);
      } catch (error) {
        console.error(
          "Menu load error:",
          error
        );

        setError(
          error instanceof Error
            ? error.message
            : "Failed to load menu"
        );
      } finally {
        setLoading(false);
      }
    };


  useEffect(() => {
    if (outletLoading) return;
    void loadMenu();
  }, [outletId, outletLoading]);


  // ==========================================================
  // CATEGORIES
  // ==========================================================

  const categories =
    useMemo(() => {
      const values =
        menu.map(
          (item) =>
            item.category
        );

      return [
        ...new Set(values),
      ].sort();
    }, [menu]);


  // ==========================================================
  // FILTERED MENU
  // ==========================================================

  const filteredMenu =
    useMemo(() => {
      const query =
        search
          .trim()
          .toLowerCase();

      return menu.filter(
        (item) => {
          const matchesSearch =
            !query ||
            item.name
              .toLowerCase()
              .includes(query);

          const matchesCategory =
            category === "all" ||
            item.category ===
              category;

          return (
            matchesSearch &&
            matchesCategory
          );
        }
      );
    }, [
      menu,
      search,
      category,
    ]);


  // ==========================================================
  // TOGGLE ACTIVE
  // ==========================================================

  const handleToggle =
    async (
      item: MenuItem
    ): Promise<void> => {
      try {
        setStatusSaving(
          item._id
        );

        const updated =
          await toggleMenuItem(
            item._id,
            !item.active,
            outletId
          );

        setMenu(
          (current) =>
            current.map(
              (currentItem) =>
                currentItem._id ===
                updated._id
                  ? updated
                  : currentItem
            )
        );
      } catch (error) {
        console.error(
          "Menu status update error:",
          error
        );

        setError(
          error instanceof Error
            ? error.message
            : "Failed to update menu status"
        );
      } finally {
        setStatusSaving(
          null
        );
      }
    };


  // ==========================================================
  // OPEN ADD FORM
  // ==========================================================

  const openAddForm =
    () => {
      setEditingItem(null);
      setShowForm(true);
      setError(null);
    };


  // ==========================================================
  // OPEN EDIT FORM
  // ==========================================================

  const openEditForm =
    (item: MenuItem) => {
      setEditingItem(item);
      setShowForm(true);
      setError(null);
    };


  // ==========================================================
  // FORM SAVED
  // ==========================================================

  const handleFormSaved =
    (savedItem: MenuItem) => {

      setMenu(
        (current) => {

          const exists =
            current.some(
              (item) =>
                item._id ===
                savedItem._id
            );

          if (exists) {
            return current.map(
              (item) =>
                item._id ===
                savedItem._id
                  ? savedItem
                  : item
            );
          }

          return [
            savedItem,
            ...current,
          ];
        }
      );

      setShowForm(false);
      setEditingItem(null);
      setError(null);
    };


  // ==========================================================
  // LOADING
  // ==========================================================

  if (outletLoading || loading) {
    return (
      <div className="rounded-2xl border border-zinc-400 bg-white p-8 text-center text-zinc-600">
        Loading menu...
      </div>
    );
  }


  // ==========================================================
  // ERROR
  // ==========================================================

  if (
    error &&
    menu.length === 0
  ) {
    return (
      <div className="rounded-2xl border border-red-300 bg-red-100 p-6">

        <p className="font-semibold text-red-900">
          Failed to load menu
        </p>

        <p className="mt-1 text-sm text-red-900">
          {error}
        </p>

        <button
          type="button"
          onClick={() => {
            void loadMenu();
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

      {/* ======================================================
          FILTERS + ADD BUTTON
      ======================================================= */}

      <div className="rounded-2xl border border-zinc-400 bg-white p-5 shadow-sm">

        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">

          <div className="grid flex-1 gap-4 md:grid-cols-2">

            {/* SEARCH */}

            <div>

              <label
                htmlFor="menu-search"
                className="mb-2 block text-sm font-medium text-zinc-800"
              >
                Search
              </label>

              <input
                id="menu-search"
                type="text"
                value={search}
                onChange={(event) => {
                  setSearch(
                    event.target.value
                  );
                }}
                placeholder="Search menu item..."
                className="w-full rounded-xl border border-zinc-400 px-4 py-3 text-sm text-zinc-950 outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
              />

            </div>


            {/* CATEGORY */}

            <div>

              <label
                htmlFor="menu-category"
                className="mb-2 block text-sm font-medium text-zinc-800"
              >
                Category
              </label>

              <select
                id="menu-category"
                value={category}
                onChange={(event) => {
                  setCategory(
                    event.target.value
                  );
                }}
                className="w-full rounded-xl border border-zinc-400 bg-white px-4 py-3 text-sm text-zinc-950 outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
              >

                <option value="all">
                  All Categories
                </option>

                {categories.map(
                  (value) => (
                    <option
                      key={value}
                      value={value}
                    >
                      {value}
                    </option>
                  )
                )}

              </select>

            </div>

          </div>


          <div className="flex gap-2">

            <button
              type="button"
              onClick={() => {
                void loadMenu();
              }}
              className="rounded-xl border border-zinc-400 bg-white px-4 py-3 text-sm font-semibold text-zinc-800 hover:bg-zinc-200"
            >
              Refresh
            </button>

            <button
              type="button"
              onClick={
                openAddForm
              }
              className="rounded-xl bg-pink-700 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-800"
            >
              + Add Item
            </button>

          </div>

        </div>


        <div className="mt-4 flex items-center justify-between text-sm text-zinc-600">

          <span>
            Showing{" "}
            <span className="font-semibold text-zinc-900">
              {
                filteredMenu.length
              }
            </span>{" "}
            of{" "}
            <span className="font-semibold text-zinc-900">
              {menu.length}
            </span>{" "}
            items
          </span>


          {(search ||
            category !==
              "all") && (

            <button
              type="button"
              onClick={() => {
                setSearch("");
                setCategory(
                  "all"
                );
              }}
              className="font-semibold text-pink-700 hover:text-pink-800"
            >
              Clear filters
            </button>

          )}

        </div>

      </div>


      {/* ======================================================
          TABLE
      ======================================================= */}

      <div className="overflow-hidden rounded-2xl border border-zinc-400 bg-white shadow-sm">

        <div className="border-b border-zinc-400 px-6 py-5">

          <h2 className="text-lg font-bold text-zinc-950">
            Menu Items
          </h2>

          <p className="mt-1 text-sm text-zinc-600">
            Add, edit and manage menu availability.
          </p>

        </div>


        {filteredMenu.length === 0 ? (

          <div className="p-10 text-center">

            <p className="font-semibold text-zinc-900">
              No menu items found.
            </p>

            <p className="mt-1 text-sm text-zinc-600">
              Try another search or add a new item.
            </p>

          </div>

        ) : (

          <div className="overflow-x-auto">

            <table className="w-full min-w-[1100px] text-left">

              <thead className="bg-zinc-200">

                <tr>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Item
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Category
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Variants
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Add-ons
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Status
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                    Actions
                  </th>

                </tr>

              </thead>


              <tbody className="divide-y divide-zinc-100">

                {filteredMenu.map(
                  (item) => (

                    <tr
                      key={
                        item._id
                      }
                      className="hover:bg-zinc-200"
                    >

                      {/* ITEM */}

                      <td className="px-6 py-5">

                        <p className="font-semibold text-zinc-950">
                          {item.name}
                        </p>

                        {item.description && (

                          <p className="mt-1 max-w-xs text-sm text-zinc-600">
                            {
                              item.description
                            }
                          </p>

                        )}

                      </td>


                      {/* CATEGORY */}

                      <td className="px-6 py-5">

                        <span className="rounded-full bg-zinc-200 px-3 py-1 text-xs font-semibold capitalize text-zinc-800">
                          {
                            item.category
                          }
                        </span>

                      </td>


                      {/* VARIANTS */}

                      <td className="px-6 py-5">

                        <div className="space-y-1">

                          {item.variants.map(
                            (
                              variant
                            ) => (

                              <p
                                key={
                                  variant.name
                                }
                                className="text-sm text-zinc-800"
                              >
                                <span className="capitalize font-medium">
                                  {
                                    variant.name
                                  }
                                </span>

                                {" — ₹"}

                                {
                                  variant.price
                                }
                              </p>

                            )
                          )}

                        </div>

                      </td>


                      {/* ADDONS */}

                      <td className="px-6 py-5">

                        <span className="text-sm font-medium text-zinc-800">
                          {
                            item.addOns
                              .length
                          }
                        </span>

                      </td>


                      {/* STATUS */}

                      <td className="px-6 py-5">

                        {item.active ? (

                          <span className="inline-flex rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                            Active
                          </span>

                        ) : (

                          <span className="inline-flex rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-900">
                            Inactive
                          </span>

                        )}

                      </td>


                      {/* ACTIONS */}

                      <td className="px-6 py-5">

                        <div className="flex gap-2">

                          <button
                            type="button"
                            onClick={() => {
                              openEditForm(
                                item
                              );
                            }}
                            className="rounded-xl border border-zinc-400 px-4 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-200"
                          >
                            Edit
                          </button>


                          <button
                            type="button"
                            disabled={
                              statusSaving ===
                              item._id
                            }
                            onClick={() => {
                              void handleToggle(
                                item
                              );
                            }}
                            className={[
                              "rounded-xl px-4 py-2 text-sm font-semibold transition",
                              item.active
                                ? "border border-red-300 text-red-900 hover:bg-red-100"
                                : "bg-emerald-600 text-white hover:bg-emerald-700",
                              statusSaving ===
                              item._id
                                ? "cursor-not-allowed opacity-50"
                                : "",
                            ].join(" ")}
                          >
                            {statusSaving ===
                            item._id
                              ? "Saving..."
                              : item.active
                                ? "Deactivate"
                                : "Activate"}
                          </button>

                        </div>

                      </td>

                    </tr>

                  )
                )}

              </tbody>

            </table>

          </div>

        )}

      </div>


      {/* ======================================================
          FORM DRAWER
      ======================================================= */}

      {showForm && (

        <MenuItemForm
          item={
            editingItem
          }
          onSaved={
            handleFormSaved
          }
          onCancel={() => {
            setShowForm(false);
            setEditingItem(
              null
            );
          }}
        />

      )}

    </div>
  );
}