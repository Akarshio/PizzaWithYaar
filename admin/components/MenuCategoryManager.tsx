"use client";

import { useEffect, useMemo, useState } from "react";
import {
  createMenuCategory,
  getMenuCategories,
  updateMenuItem,
  type MenuCategory,
  type MenuItem,
} from "@/lib/api";
import { useAdminOutlet } from "./AdminOutletProvider";

interface MenuCategoryManagerProps {
  menu: MenuItem[];
  onMenuChanged: (item: MenuItem) => void;
  onAddNewItem: (category: string) => void;
}

export default function MenuCategoryManager({
  menu,
  onMenuChanged,
  onAddNewItem,
}: MenuCategoryManagerProps) {
  const { outletId, isOwner } = useAdminOutlet();
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [itemToAdd, setItemToAdd] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadCategories = async () => {
    if (!outletId) return;
    try {
      setLoading(true);
      const data = await getMenuCategories(outletId);
      setCategories(data);
      setSelectedCategory((current) =>
        current && data.some((category) => category.name === current)
          ? current
          : data[0]?.name ?? "",
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load categories");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCategories();
  }, [outletId]);

  const selectedItems = useMemo(
    () => menu.filter((item) => item.category === selectedCategory),
    [menu, selectedCategory],
  );

  const availableItems = useMemo(
    () => menu.filter((item) => item.category !== selectedCategory),
    [menu, selectedCategory],
  );

  const handleCreate = async () => {
    const name = newCategory.trim();
    if (!name || !outletId) return;

    try {
      setSaving(true);
      setError(null);
      const created = await createMenuCategory({ outletId, name });
      setCategories((current) => [...current, { ...created, itemCount: 0 }].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedCategory(created.name);
      setNewCategory("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create category");
    } finally {
      setSaving(false);
    }
  };

  const handleAddExisting = async () => {
    const item = availableItems.find((candidate) => candidate._id === itemToAdd);
    if (!item || !selectedCategory) return;

    try {
      setSaving(true);
      setError(null);
      const updated = await updateMenuItem(item._id, {
        outletId: outletId ?? undefined,
        category: selectedCategory,
      });
      onMenuChanged(updated);
      setItemToAdd("");
      await loadCategories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add item to category");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-zinc-400 bg-white p-5 shadow-sm">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-pink-700">
            Categories
          </p>
          <h2 className="mt-1 text-lg font-bold text-zinc-950">
            Organize your menu
          </h2>
          <p className="mt-1 text-sm text-zinc-600">
            Create categories, add existing items, or start a new item directly in the selected category.
          </p>
        </div>

        {isOwner ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              value={newCategory}
              onChange={(event) => setNewCategory(event.target.value)}
              placeholder="New category name"
              className="rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
            />
            <button
              type="button"
              disabled={saving || !newCategory.trim()}
              onClick={() => void handleCreate()}
              className="rounded-xl bg-pink-700 px-4 py-3 text-sm font-semibold text-white hover:bg-pink-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              + Create Category
            </button>
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="mt-4 rounded-xl border border-red-300 bg-red-100 px-4 py-3 text-sm text-red-900">
          {error}
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {loading ? (
          <span className="text-sm text-zinc-500">Loading categories...</span>
        ) : categories.length === 0 ? (
          <span className="text-sm text-zinc-500">No categories yet.</span>
        ) : (
          categories.map((category) => (
            <button
              key={category._id}
              type="button"
              onClick={() => setSelectedCategory(category.name)}
              className={[
                "rounded-full border px-4 py-2 text-sm font-semibold transition",
                selectedCategory === category.name
                  ? "border-pink-700 bg-pink-700 text-white"
                  : "border-zinc-400 bg-white text-zinc-800 hover:bg-zinc-100",
              ].join(" ")}
            >
              {category.name}
              <span className="ml-2 opacity-75">{category.itemCount}</span>
            </button>
          ))
        )}
      </div>

      {selectedCategory ? (
        <div className="mt-5 grid gap-4 xl:grid-cols-[1fr_auto]">
          <div className="rounded-2xl border border-zinc-300 bg-zinc-50 p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-zinc-950">{selectedCategory}</p>
                <p className="mt-1 text-xs text-zinc-600">
                  {selectedItems.length} item{selectedItems.length === 1 ? "" : "s"} in this category.
                </p>
              </div>
              {isOwner ? (
                <button
                  type="button"
                  onClick={() => onAddNewItem(selectedCategory)}
                  className="rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800"
                >
                  + New Item Here
                </button>
              ) : null}
            </div>

            {selectedItems.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {selectedItems.map((item) => (
                  <span
                    key={item._id}
                    className="rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800"
                  >
                    {item.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-4 text-sm text-zinc-600">
                No items are assigned yet. Add an existing item from the panel on the right.
              </p>
            )}
          </div>

          {isOwner ? (
            <div className="rounded-2xl border border-zinc-300 bg-white p-4 xl:w-[360px]">
              <p className="text-sm font-bold text-zinc-950">Add existing item</p>
              <p className="mt-1 text-xs text-zinc-600">Move an existing menu item into this category.</p>
              <select
                value={itemToAdd}
                onChange={(event) => setItemToAdd(event.target.value)}
                className="mt-3 w-full rounded-xl border border-zinc-400 bg-white px-4 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
              >
                <option value="">Select an item...</option>
                {availableItems.map((item) => (
                  <option key={item._id} value={item._id}>
                    {item.name} · {item.category}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={saving || !itemToAdd}
                onClick={() => void handleAddExisting()}
                className="mt-3 w-full rounded-xl border border-pink-300 bg-pink-50 px-4 py-3 text-sm font-semibold text-pink-800 hover:bg-pink-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Add to {selectedCategory}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
