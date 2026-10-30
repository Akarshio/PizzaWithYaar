"use client";

import {
  FormEvent,
  useEffect,
  useState,
} from "react";

import {
  createMenuItem,
  updateMenuItem,
  type CreateMenuItemInput,
  type MenuAddOn,
  type MenuItem,
  type MenuVariant,
} from "@/lib/api";

import { useAdminOutlet } from "./AdminOutletProvider";

interface MenuItemFormProps {
  item?: MenuItem | null;
  initialCategory?: string;
  onSaved: (item: MenuItem) => void;
  onCancel: () => void;
}

const EMPTY_VARIANT: MenuVariant = {
  name: "",
  price: 0,
  active: true,
};

const EMPTY_ADDON: MenuAddOn = {
  name: "",
  active: true,
  prices: {},
};

export default function MenuItemForm({
  item,
  initialCategory = "",
  onSaved,
  onCancel,
}: MenuItemFormProps) {
  const { outletId } = useAdminOutlet();

  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [globalProductKey, setGlobalProductKey] = useState("");
  const [description, setDescription] =
    useState("");

  const [variants, setVariants] =
    useState<MenuVariant[]>([
      {
        ...EMPTY_VARIANT,
      },
    ]);

  const [addOns, setAddOns] =
    useState<MenuAddOn[]>([]);

  const [active, setActive] =
    useState(true);

  const [saving, setSaving] =
    useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const isEdit = Boolean(item);

  useEffect(() => {
    if (!item) {
      setName("");
      setCategory(initialCategory);
      setGlobalProductKey("");
      setDescription("");
      setVariants([
        {
          ...EMPTY_VARIANT,
        },
      ]);
      setAddOns([]);
      setActive(true);
      setError(null);
      return;
    }

    setName(item.name);
    setCategory(item.category);
    setGlobalProductKey(item.globalProductKey ?? "");
    setDescription(
      item.description ?? ""
    );
    setVariants(
      item.variants.length > 0
        ? item.variants.map(
            (variant) => ({
              name: variant.name,
              price: variant.price,
              active: variant.active !== false,
            })
          )
        : [
            {
              ...EMPTY_VARIANT,
            },
          ]
    );
    setAddOns(
      item.addOns.map(
        (addon) => ({
          name: addon.name,
          active: addon.active !== false,
          prices: {
            ...addon.prices,
          },
        })
      )
    );
    setActive(item.active);
    setError(null);
  }, [item]);

  const updateVariant = (
    index: number,
    field: keyof MenuVariant,
    value: string
  ) => {
    setVariants((current) =>
      current.map((variant, variantIndex) => {
        if (variantIndex !== index) {
          return variant;
        }

        if (field === "name") {
          return {
            ...variant,
            name: value,
          };
        }

        return {
          ...variant,
          price:
            Number(value) || 0,
        };
      })
    );
  };

  const addVariant = () => {
    setVariants((current) => [
      ...current,
      {
        ...EMPTY_VARIANT,
      },
    ]);
  };

  const removeVariant = (
    index: number
  ) => {
    setVariants((current) =>
      current.filter(
        (_, variantIndex) =>
          variantIndex !== index
      )
    );
  };

  const toggleVariantActive = (index: number) => {
    setVariants((current) => current.map((variant, variantIndex) =>
      variantIndex === index
        ? { ...variant, active: variant.active !== false ? false : true }
        : variant,
    ));
  };

  const updateAddOn = (
    index: number,
    field: "name" | "regular" | "medium" | "big",
    value: string
  ) => {
    setAddOns((current) =>
      current.map((addon, addonIndex) => {
        if (addonIndex !== index) {
          return addon;
        }

        if (field === "name") {
          return {
            ...addon,
            name: value,
          };
        }

        return {
          ...addon,
          prices: {
            ...addon.prices,
            [field]:
              value.trim() === ""
                ? undefined
                : Number(value) || 0,
          },
        };
      })
    );
  };

  const addAddOn = () => {
    setAddOns((current) => [
      ...current,
      {
        ...EMPTY_ADDON,
      },
    ]);
  };

  const removeAddOn = (
    index: number
  ) => {
    setAddOns((current) =>
      current.filter(
        (_, addonIndex) =>
          addonIndex !== index
      )
    );
  };

  const toggleAddOnActive = (index: number) => {
    setAddOns((current) => current.map((addon, addonIndex) =>
      addonIndex === index
        ? { ...addon, active: addon.active !== false ? false : true }
        : addon,
    ));
  };

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    setError(null);

    const trimmedName =
      name.trim();

    const trimmedCategory =
      category.trim();

    if (!trimmedName) {
      setError(
        "Menu item name is required."
      );
      return;
    }

    if (!trimmedCategory) {
      setError(
        "Category is required."
      );
      return;
    }

    const cleanedVariants =
      variants
        .map((variant) => ({
          name:
            variant.name.trim(),
          price:
            Number(variant.price),
          active: variant.active !== false,
        }))
        .filter(
          (variant) =>
            variant.name &&
            Number.isFinite(
              variant.price
            ) &&
            variant.price >= 0
        );

    if (
      cleanedVariants.length === 0
    ) {
      setError(
        "Add at least one valid variant."
      );
      return;
    }

    const duplicateVariantNames =
      new Set<string>();

    for (
      const variant of cleanedVariants
    ) {
      const normalized =
        variant.name.toLowerCase();

      if (
        duplicateVariantNames.has(
          normalized
        )
      ) {
        setError(
          "Variant names must be unique."
        );
        return;
      }

      duplicateVariantNames.add(
        normalized
      );
    }

    const cleanedAddOns =
      addOns
        .map((addon) => ({
          name:
            addon.name.trim(),
          active: addon.active !== false,
          prices: {
            regular:
              addon.prices.regular,
            medium:
              addon.prices.medium,
            big:
              addon.prices.big,
          },
        }))
        .filter(
          (addon) =>
            addon.name.length > 0
        );

    const payload: CreateMenuItemInput = {
      outletId: outletId ?? "",
      name: trimmedName,
      category: trimmedCategory,
      globalProductKey: globalProductKey.trim() || null,
      description:
        description.trim(),
      variants:
        cleanedVariants,
      addOns:
        cleanedAddOns,
      active,
    };

    try {
      setSaving(true);

      const savedItem = item
        ? await updateMenuItem(
            item._id,
            payload
          )
        : await createMenuItem(
            payload
          );

      onSaved(savedItem);
    } catch (error) {
      console.error(
        "Menu save error:",
        error
      );

      setError(
        error instanceof Error
          ? error.message
          : "Failed to save menu item"
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close menu item form"
        onClick={onCancel}
        className="absolute inset-0 bg-black/40"
      />

      <div className="absolute right-0 top-0 h-full w-full max-w-2xl overflow-y-auto bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-400 bg-white px-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-pink-700">
              Menu Management
            </p>

            <h2 className="mt-1 text-xl font-bold text-zinc-950">
              {isEdit
                ? "Edit Menu Item"
                : "Add Menu Item"}
            </h2>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-zinc-400 px-3 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-200"
          >
            Close
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-7 p-6"
        >
          {/* BASIC INFO */}

          <section>
            <h3 className="text-sm font-bold uppercase tracking-wide text-zinc-600">
              Basic Information
            </h3>

            <div className="mt-3 space-y-4">
              <div>
                <label
                  htmlFor="menu-name"
                  className="mb-2 block text-sm font-medium text-zinc-800"
                >
                  Name
                </label>

                <input
                  id="menu-name"
                  value={name}
                  onChange={(event) =>
                    setName(
                      event.target.value
                    )
                  }
                  placeholder="Fresh Veggie"
                  className="w-full rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
                />
              </div>

              <div>
                <label
                  htmlFor="menu-category"
                  className="mb-2 block text-sm font-medium text-zinc-800"
                >
                  Category
                </label>

                <input
                  id="menu-category"
                  value={category}
                  onChange={(event) =>
                    setCategory(
                      event.target.value
                    )
                  }
                  placeholder="Pizza"
                  className="w-full rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
                />
              </div>

              <div>
                <label
                  htmlFor="menu-global-product-key"
                  className="mb-2 block text-sm font-medium text-zinc-800"
                >
                  Shared Global Product Key (optional)
                </label>
                <input
                  id="menu-global-product-key"
                  value={globalProductKey}
                  onChange={(event) => setGlobalProductKey(event.target.value)}
                  disabled={Boolean(item?.globalProductKey)}
                  placeholder="paneer_pizza"
                  maxLength={80}
                  className="w-full rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200 disabled:bg-zinc-100"
                />
                <p className="mt-1 text-xs text-zinc-500">
                  On new items, leaving this blank generates an initial key from the product name and category. For an existing item without a key, assign it explicitly here. Equivalent products at other outlets must use the exact same key (enter it explicitly when names differ). Renaming or changing category will not recompute an assigned key; assigned keys are locked to protect global coupon targeting. Corrections to an assigned key require the owner-only audited remap operation.
                </p>
              </div>

              <div>
                <label
                  htmlFor="menu-description"
                  className="mb-2 block text-sm font-medium text-zinc-800"
                >
                  Description
                </label>

                <textarea
                  id="menu-description"
                  value={description}
                  onChange={(event) =>
                    setDescription(
                      event.target.value
                    )
                  }
                  rows={3}
                  placeholder="Describe the menu item..."
                  className="w-full rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200"
                />
              </div>
            </div>
          </section>

          {/* VARIANTS */}

          <section>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wide text-zinc-600">
                  Variants & Prices
                </h3>

                <p className="mt-1 text-xs text-zinc-500">
                  Example: regular, medium, big
                </p>
              </div>

              <button
                type="button"
                onClick={addVariant}
                className="rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-800"
              >
                + Add Variant
              </button>
            </div>

            <div className="mt-3 space-y-3">
              {variants.map(
                (variant, index) => (
                  <div
                    key={index}
                    className="grid gap-3 rounded-2xl border border-zinc-400 p-4 md:grid-cols-[1fr_160px_auto]"
                  >
                    <input
                      value={
                        variant.name
                      }
                      onChange={(event) =>
                        updateVariant(
                          index,
                          "name",
                          event.target
                            .value
                        )
                      }
                      placeholder="Regular"
                      className="rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600"
                    />

                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        variant.price
                      }
                      onChange={(event) =>
                        updateVariant(
                          index,
                          "price",
                          event.target
                            .value
                        )
                      }
                      placeholder="0"
                      className="rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600"
                    />

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => toggleVariantActive(index)}
                        className={variant.active === false
                          ? "rounded-xl border border-emerald-300 px-3 py-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                          : "rounded-xl border border-amber-300 px-3 py-3 text-sm font-semibold text-amber-800 hover:bg-amber-50"}
                      >
                        {variant.active === false ? "Enable" : "Disable"}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeVariant(index)}
                        disabled={variants.length === 1}
                        className="rounded-xl border border-red-300 px-3 py-3 text-sm font-semibold text-red-900 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                )
              )}
            </div>
          </section>

          {/* ADDONS */}

          <section>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wide text-zinc-600">
                  Add-ons
                </h3>

                <p className="mt-1 text-xs text-zinc-500">
                  Leave a size blank when unavailable.
                </p>
              </div>

              <button
                type="button"
                onClick={addAddOn}
                className="rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-800"
              >
                + Add Add-on
              </button>
            </div>

            <div className="mt-3 space-y-3">
              {addOns.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-zinc-400 p-5 text-sm text-zinc-600">
                  No add-ons configured.
                </div>
              ) : (
                addOns.map(
                  (addon, index) => (
                    <div
                      key={index}
                      className="space-y-3 rounded-2xl border border-zinc-400 p-4"
                    >
                      <div className="flex gap-3">
                        <input
                          value={
                            addon.name
                          }
                          onChange={(
                            event
                          ) =>
                            updateAddOn(
                              index,
                              "name",
                              event.target
                                .value
                            )
                          }
                          placeholder="Extra Cheese"
                          className="flex-1 rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600"
                        />

                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => toggleAddOnActive(index)}
                            className={addon.active === false
                              ? "rounded-xl border border-emerald-300 px-3 py-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                              : "rounded-xl border border-amber-300 px-3 py-3 text-sm font-semibold text-amber-800 hover:bg-amber-50"}
                          >
                            {addon.active === false ? "Enable" : "Disable"}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeAddOn(index)}
                            className="rounded-xl border border-red-300 px-3 py-3 text-sm font-semibold text-red-900 hover:bg-red-100"
                          >
                            Remove
                          </button>
                        </div>
                      </div>

                      <div className="grid gap-3 md:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-zinc-600">
                            Regular
                          </label>

                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={
                              addon.prices
                                .regular ??
                              ""
                            }
                            onChange={(
                              event
                            ) =>
                              updateAddOn(
                                index,
                                "regular",
                                event.target
                                  .value
                              )
                            }
                            className="w-full rounded-xl border border-zinc-400 px-3 py-2.5 text-sm outline-none focus:border-pink-600"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-medium text-zinc-600">
                            Medium
                          </label>

                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={
                              addon.prices
                                .medium ??
                              ""
                            }
                            onChange={(
                              event
                            ) =>
                              updateAddOn(
                                index,
                                "medium",
                                event.target
                                  .value
                              )
                            }
                            className="w-full rounded-xl border border-zinc-400 px-3 py-2.5 text-sm outline-none focus:border-pink-600"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-medium text-zinc-600">
                            Big
                          </label>

                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={
                              addon.prices
                                .big ??
                              ""
                            }
                            onChange={(
                              event
                            ) =>
                              updateAddOn(
                                index,
                                "big",
                                event.target
                                  .value
                              )
                            }
                            className="w-full rounded-xl border border-zinc-400 px-3 py-2.5 text-sm outline-none focus:border-pink-600"
                          />
                        </div>
                      </div>
                    </div>
                  )
                )
              )}
            </div>
          </section>

          {/* ACTIVE */}

          <section className="rounded-2xl border border-zinc-400 p-4">
            <label className="flex cursor-pointer items-center justify-between gap-4">
              <div>
                <p className="font-semibold text-zinc-950">
                  Available in menu
                </p>

                <p className="mt-1 text-sm text-zinc-600">
                  Inactive items are hidden from the customer/agent menu.
                </p>
              </div>

              <input
                type="checkbox"
                checked={active}
                onChange={(event) =>
                  setActive(
                    event.target.checked
                  )
                }
                className="h-5 w-5 accent-pink-600"
              />
            </label>
          </section>

          {/* ERROR */}

          {error && (
            <div className="rounded-xl border border-red-300 bg-red-100 px-4 py-3 text-sm text-red-900">
              {error}
            </div>
          )}

          {/* ACTIONS */}

          <div className="flex justify-end gap-3 border-t border-zinc-400 pt-5">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="rounded-xl border border-zinc-400 px-5 py-3 text-sm font-semibold text-zinc-800 hover:bg-zinc-200 disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-pink-700 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving
                ? "Saving..."
                : isEdit
                  ? "Save Changes"
                  : "Create Item"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}