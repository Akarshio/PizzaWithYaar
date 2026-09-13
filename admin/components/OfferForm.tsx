"use client";

import {
  FormEvent,
  useEffect,
  useState,
} from "react";

import {
  createOffer,
  getAdminMenu,
  updateOffer,
  type MenuItem,
  type Offer,
  type CreateOfferInput,
} from "@/lib/api";

interface OfferFormProps {
  offer?: Offer | null;

  outletId?: string;

  onSaved: (
    offer: Offer
  ) => void;

  onCancel: () => void;
}

const toDateTimeLocal = (
  value?: string
): string => {

  if (!value) {
    return "";
  }

  const date =
    new Date(value);

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return "";
  }

  const pad = (
    number: number
  ) =>
    String(number)
      .padStart(2, "0");

  return `${date.getFullYear()}-${pad(
    date.getMonth() + 1
  )}-${pad(
    date.getDate()
  )}T${pad(
    date.getHours()
  )}:${pad(
    date.getMinutes()
  )}`;
};


export default function OfferForm({
  offer,
  outletId,
  onSaved,
  onCancel,
}: OfferFormProps) {

  const [
    name,
    setName,
  ] = useState("");

  const [
    discountType,
    setDiscountType,
  ] = useState<
    "flat" | "percentage"
  >("flat");

  const [
    discountValue,
    setDiscountValue,
  ] = useState("");

  const [
    minOrderValue,
    setMinOrderValue,
  ] = useState("");

  const [
    maxDiscount,
    setMaxDiscount,
  ] = useState("");

  const [
    startAt,
    setStartAt,
  ] = useState("");

  const [
    endAt,
    setEndAt,
  ] = useState("");

  const [
    selectedProducts,
    setSelectedProducts,
  ] = useState<string[]>([]);

  const [
    selectedCategories,
    setSelectedCategories,
  ] = useState<string[]>([]);

  const [
    excludedProducts,
    setExcludedProducts,
  ] = useState<string[]>([]);

  const [
    excludedCategories,
    setExcludedCategories,
  ] = useState<string[]>([]);

  const [
    menuItems,
    setMenuItems,
  ] = useState<MenuItem[]>([]);

  const [
    menuLoading,
    setMenuLoading,
  ] = useState(false);

  const [
    saving,
    setSaving,
  ] = useState(false);

  const [
    error,
    setError,
  ] = useState<
    string | null
  >(null);


  const isEdit =
    Boolean(offer);


  useEffect(() => {

    if (!offer) {

      setName("");

      setDiscountType(
        "flat"
      );

      setDiscountValue("");

      setMinOrderValue("");

      setMaxDiscount("");

      setStartAt("");

      setEndAt("");

      setSelectedProducts([]);
      setSelectedCategories([]);
      setExcludedProducts([]);
      setExcludedCategories([]);

      setError(null);

      return;
    }


    setName(
      offer.name
    );

    setDiscountType(
      offer.discountType
    );

    setDiscountValue(
      String(
        offer.discountValue
      )
    );

    setMinOrderValue(
      String(
        offer.minOrderValue
      )
    );

    setMaxDiscount(
      offer.maxDiscount !==
      undefined
        ? String(
            offer.maxDiscount
          )
        : ""
    );

    setStartAt(
      toDateTimeLocal(
        offer.startAt
      )
    );

    setEndAt(
      toDateTimeLocal(
        offer.endAt
      )
    );

    setSelectedProducts(
      (offer.selectedProducts ?? []).map(
        (id) => String(id)
      )
    );

    setSelectedCategories(
      offer.selectedCategories ?? []
    );

    setExcludedProducts(
      (offer.excludedItems?.products ?? []).map(
        (id) => String(id)
      )
    );

    setExcludedCategories(
      offer.excludedItems?.categories ?? []
    );

    setError(null);

  }, [offer]);


  useEffect(() => {
    const resolvedOutletId =
      outletId ??
      offer?.outletId ??
      "";

    if (!resolvedOutletId) {
      setMenuItems([]);
      return;
    }

    let cancelled = false;

    const loadMenu = async () => {
      try {
        setMenuLoading(true);
        const items = await getAdminMenu(
          resolvedOutletId
        );

        if (!cancelled) {
          setMenuItems(
            Array.isArray(items) ? items : []
          );
        }
      } catch (error) {
        console.error(
          "Offer menu load error:",
          error
        );
        if (!cancelled) {
          setMenuItems([]);
        }
      } finally {
        if (!cancelled) {
          setMenuLoading(false);
        }
      }
    };

    void loadMenu();

    return () => {
      cancelled = true;
    };
  }, [outletId, offer?.outletId]);

  const categoryOptions = Array.from(
    new Set(
      menuItems
        .map((item) => item.category?.trim() ?? "")
        .filter(Boolean)
    )
  ).sort();


  const handleSubmit =
    async (
      event: FormEvent<HTMLFormElement>
    ) => {

      event.preventDefault();

      setError(null);


      const trimmedName =
        name.trim();

      const discount =
        Number(
          discountValue
        );

      const minimum =
        Number(
          minOrderValue
        );


      if (!trimmedName) {
        setError(
          "Offer name is required."
        );
        return;
      }


      if (
        !Number.isFinite(
          discount
        ) ||
        discount <= 0
      ) {
        setError(
          "Discount value must be greater than 0."
        );
        return;
      }


      if (
        discountType ===
          "percentage" &&
        discount > 100
      ) {
        setError(
          "Percentage discount cannot exceed 100."
        );
        return;
      }


      if (
        !Number.isFinite(
          minimum
        ) ||
        minimum < 0
      ) {
        setError(
          "Minimum order value cannot be negative."
        );
        return;
      }


      if (
        !startAt ||
        !endAt
      ) {
        setError(
          "Start and end date are required."
        );
        return;
      }


      const start =
        new Date(startAt);

      const end =
        new Date(endAt);


      if (
        Number.isNaN(
          start.getTime()
        ) ||
        Number.isNaN(
          end.getTime()
        )
      ) {
        setError(
          "Invalid start or end date."
        );
        return;
      }


      if (
        start >= end
      ) {
        setError(
          "Start date must be before end date."
        );
        return;
      }


      const resolvedOutletId =
        outletId ??
        offer?.outletId ??
        "";

      if (!resolvedOutletId) {
        setError(
          "Outlet is required."
        );
        return;
      }

      const data:
        CreateOfferInput = {
        outletId:
          resolvedOutletId,

        name:
          trimmedName,

        discountType,

        discountValue:
          discount,

        minOrderValue:
          minimum,

        ...(discountType ===
          "percentage" &&
        maxDiscount.trim()
          ? {
              maxDiscount:
                Number(
                  maxDiscount
                ),
            }
          : {}),

        startAt:
          start.toISOString(),

        endAt:
          end.toISOString(),

        selectedProducts,
        selectedCategories,
        excludedItems: {
          products: excludedProducts,
          categories: excludedCategories,
        },
      };


      if (
        data.maxDiscount !==
          undefined &&
        (
          !Number.isFinite(
            data.maxDiscount
          ) ||
          data.maxDiscount < 0
        )
      ) {
        setError(
          "Maximum discount cannot be negative."
        );
        return;
      }


      try {

        setSaving(true);


        const saved =
          offer
            ? await updateOffer(
                offer._id,
                data
              )
            : await createOffer(
                data
              );


        onSaved(
          saved
        );

      } catch (error) {

        console.error(
          "Offer save error:",
          error
        );

        setError(
          error instanceof Error
            ? error.message
            : "Failed to save offer"
        );

      } finally {

        setSaving(false);
      }
    };


  return (
    <div className="fixed inset-0 z-50">

      <button
        type="button"
        aria-label="Close offer form"
        onClick={onCancel}
        className="absolute inset-0 bg-black/40"
      />


      <div className="absolute right-0 top-0 h-full w-full max-w-xl overflow-y-auto bg-white shadow-2xl">

        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-200 bg-white px-6 py-5">

          <div>

            <p className="text-xs font-semibold uppercase tracking-wide text-pink-600">
              Offer Management
            </p>

            <h2 className="mt-1 text-xl font-bold text-zinc-900">
              {isEdit
                ? "Edit Offer"
                : "Add Offer"}
            </h2>

          </div>


          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-zinc-300 px-3 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
          >
            Close
          </button>

        </div>


        <form
          onSubmit={
            handleSubmit
          }
          className="space-y-6 p-6"
        >

          {/* NAME */}

          <div>

            <label
              htmlFor="offer-name"
              className="mb-2 block text-sm font-medium text-zinc-700"
            >
              Offer Name
            </label>

            <input
              id="offer-name"
              value={name}
              onChange={(event) =>
                setName(
                  event.target
                    .value
                )
              }
              placeholder="₹80 OFF"
              className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500"
            />

          </div>


          {/* DISCOUNT TYPE */}

          <div>

            <label
              htmlFor="discount-type"
              className="mb-2 block text-sm font-medium text-zinc-700"
            >
              Discount Type
            </label>

            <select
              id="discount-type"
              value={
                discountType
              }
              onChange={(event) =>
                setDiscountType(
                  event.target
                    .value as
                    | "flat"
                    | "percentage"
                )
              }
              className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
            >

              <option value="flat">
                Flat
              </option>

              <option value="percentage">
                Percentage
              </option>

            </select>

          </div>


          {/* DISCOUNT VALUE */}

          <div>

            <label
              htmlFor="discount-value"
              className="mb-2 block text-sm font-medium text-zinc-700"
            >
              Discount Value
            </label>

            <input
              id="discount-value"
              type="number"
              min="0"
              step="0.01"
              value={
                discountValue
              }
              onChange={(event) =>
                setDiscountValue(
                  event.target
                    .value
                )
              }
              placeholder={
                discountType ===
                "percentage"
                  ? "10"
                  : "80"
              }
              className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500"
            />

            <p className="mt-1 text-xs text-zinc-400">
              {discountType ===
              "percentage"
                ? "Example: 10 means 10% off."
                : "Example: 80 means ₹80 off."}
            </p>

          </div>


          {/* MIN ORDER */}

          <div>

            <label
              htmlFor="min-order"
              className="mb-2 block text-sm font-medium text-zinc-700"
            >
              Minimum Order Value
            </label>

            <input
              id="min-order"
              type="number"
              min="0"
              step="0.01"
              value={
                minOrderValue
              }
              onChange={(event) =>
                setMinOrderValue(
                  event.target
                    .value
                )
              }
              placeholder="200"
              className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500"
            />

          </div>


          {/* MAX DISCOUNT */}

          {discountType ===
            "percentage" && (

            <div>

              <label
                htmlFor="max-discount"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                Maximum Discount
              </label>

              <input
                id="max-discount"
                type="number"
                min="0"
                step="0.01"
                value={
                  maxDiscount
                }
                onChange={(event) =>
                  setMaxDiscount(
                    event.target
                      .value
                  )
                }
                placeholder="200"
                className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500"
              />

              <p className="mt-1 text-xs text-zinc-400">
                Optional. Used only for percentage offers.
              </p>

            </div>

          )}


          {/* TARGETING */}

          <div className="space-y-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
            <div>
              <p className="text-sm font-semibold text-zinc-800">
                Offer Targeting
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Empty selections mean all items are eligible.
                Exclusions always take priority over selections.
              </p>
            </div>

            <div>
              <label htmlFor="selected-products" className="mb-2 block text-sm font-medium text-zinc-700">
                Selected Products
              </label>
              <select
                id="selected-products"
                multiple
                value={selectedProducts}
                disabled={menuLoading}
                onChange={(event) =>
                  setSelectedProducts(
                    Array.from(event.target.selectedOptions).map(
                      (option) => option.value
                    )
                  )
                }
                className="min-h-32 w-full rounded-xl border border-zinc-300 bg-white px-3 py-3 text-sm outline-none focus:border-pink-500"
              >
                {menuItems.map((item) => (
                  <option key={item._id} value={item._id}>
                    {item.name} — {item.category}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-zinc-400">
                Ctrl/Cmd + click to select multiple products.
              </p>
            </div>

            <div>
              <label htmlFor="selected-categories" className="mb-2 block text-sm font-medium text-zinc-700">
                Selected Categories
              </label>
              <select
                id="selected-categories"
                multiple
                value={selectedCategories}
                disabled={menuLoading}
                onChange={(event) =>
                  setSelectedCategories(
                    Array.from(event.target.selectedOptions).map(
                      (option) => option.value
                    )
                  )
                }
                className="min-h-28 w-full rounded-xl border border-zinc-300 bg-white px-3 py-3 text-sm outline-none focus:border-pink-500"
              >
                {categoryOptions.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="excluded-products" className="mb-2 block text-sm font-medium text-zinc-700">
                Excluded Products
              </label>
              <select
                id="excluded-products"
                multiple
                value={excludedProducts}
                disabled={menuLoading}
                onChange={(event) =>
                  setExcludedProducts(
                    Array.from(event.target.selectedOptions).map(
                      (option) => option.value
                    )
                  )
                }
                className="min-h-32 w-full rounded-xl border border-zinc-300 bg-white px-3 py-3 text-sm outline-none focus:border-pink-500"
              >
                {menuItems.map((item) => (
                  <option key={item._id} value={item._id}>
                    {item.name} — {item.category}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="excluded-categories" className="mb-2 block text-sm font-medium text-zinc-700">
                Excluded Categories
              </label>
              <select
                id="excluded-categories"
                multiple
                value={excludedCategories}
                disabled={menuLoading}
                onChange={(event) =>
                  setExcludedCategories(
                    Array.from(event.target.selectedOptions).map(
                      (option) => option.value
                    )
                  )
                }
                className="min-h-28 w-full rounded-xl border border-zinc-300 bg-white px-3 py-3 text-sm outline-none focus:border-pink-500"
              >
                {categoryOptions.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-zinc-400">
                {menuLoading
                  ? "Loading menu items..."
                  : "Exclusions override selected products/categories."}
              </p>
            </div>
          </div>


          {/* DATES */}

          <div className="grid gap-4 md:grid-cols-2">

            <div>

              <label
                htmlFor="offer-start"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                Start
              </label>

              <input
                id="offer-start"
                type="datetime-local"
                value={
                  startAt
                }
                onChange={(event) =>
                  setStartAt(
                    event.target
                      .value
                  )
                }
                className="w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm outline-none focus:border-pink-500"
              />

            </div>


            <div>

              <label
                htmlFor="offer-end"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                End
              </label>

              <input
                id="offer-end"
                type="datetime-local"
                value={
                  endAt
                }
                onChange={(event) =>
                  setEndAt(
                    event.target
                      .value
                  )
                }
                className="w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm outline-none focus:border-pink-500"
              />

            </div>

          </div>


          {/* ERROR */}

          {error && (

            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>

          )}


          {/* ACTIONS */}

          <div className="flex justify-end gap-3 border-t border-zinc-200 pt-5">

            <button
              type="button"
              onClick={
                onCancel
              }
              disabled={saving}
              className="rounded-xl border border-zinc-300 px-5 py-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              Cancel
            </button>


            <button
              type="submit"
              disabled={
                saving
              }
              className="rounded-xl bg-pink-600 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving
                ? "Saving..."
                : isEdit
                  ? "Save Changes"
                  : "Create Offer"}
            </button>

          </div>

        </form>

      </div>

    </div>
  );
}