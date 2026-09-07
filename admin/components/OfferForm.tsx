"use client";

import {
  FormEvent,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  createOffer,
  updateOffer,
  type CreateOfferInput,
  type Offer,
} from "@/lib/api";

import {
  useAdminOutlet,
} from "./AdminOutletProvider";

interface OfferFormProps {
  offer: Offer | null;

  onSaved: (
    offer: Offer
  ) => void;

  onCancel: () => void;
}

export default function OfferForm({
  offer,
  onSaved,
  onCancel,
}: OfferFormProps) {
  // ==========================================================
  // CURRENT SELECTED OUTLET
  // ==========================================================

  const {
    selectedOutletId,
  } = useAdminOutlet();

  // ==========================================================
  // FORM STATE
  // ==========================================================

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
    active,
    setActive,
  ] = useState(true);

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

  // ==========================================================
  // LOAD EDIT DATA
  // ==========================================================

  useEffect(() => {
    if (!offer) {
      setName("");
      setDiscountType("flat");
      setDiscountValue("");
      setMinOrderValue("");
      setMaxDiscount("");
      setStartAt("");
      setEndAt("");
      setActive(true);
      setError(null);

      return;
    }

    setName(
      offer.name ?? ""
    );

    setDiscountType(
      offer.discountType
    );

    setDiscountValue(
      String(
        offer.discountValue ?? ""
      )
    );

    setMinOrderValue(
      String(
        offer.minOrderValue ?? ""
      )
    );

    setMaxDiscount(
      offer.maxDiscount !==
        undefined &&
      offer.maxDiscount !==
        null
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

    setActive(
      offer.active
    );

    setError(null);
  }, [offer]);

  // ==========================================================
  // HELPERS
  // ==========================================================

  const isEditing =
    Boolean(offer);

  const title =
    isEditing
      ? "Edit Offer"
      : "Create Offer";

  const submitLabel =
    saving
      ? isEditing
        ? "Updating..."
        : "Creating..."
      : isEditing
        ? "Update Offer"
        : "Create Offer";

  const parsedDiscount =
    useMemo(
      () =>
        Number(
          discountValue
        ),
      [discountValue]
    );

  const parsedMinimum =
    useMemo(
      () =>
        Number(
          minOrderValue
        ),
      [minOrderValue]
    );

  // ==========================================================
  // SUBMIT
  // ==========================================================

  const handleSubmit =
    async (
      event: FormEvent<HTMLFormElement>
    ): Promise<void> => {
      event.preventDefault();

      setError(null);

      // --------------------------------------------------------
      // OUTLET
      // --------------------------------------------------------

      if (
        !selectedOutletId &&
        !offer?.outletId
      ) {
        setError(
          "Please select an outlet first."
        );

        return;
      }

      const outletId =
        offer?.outletId ??
        selectedOutletId;

      if (!outletId) {
        setError(
          "Outlet is required."
        );

        return;
      }

      // --------------------------------------------------------
      // BASIC VALIDATION
      // --------------------------------------------------------

      const trimmedName =
        name.trim();

      if (!trimmedName) {
        setError(
          "Offer name is required."
        );

        return;
      }

      if (
        !Number.isFinite(
          parsedDiscount
        ) ||
        parsedDiscount <= 0
      ) {
        setError(
          "Discount value must be greater than 0."
        );

        return;
      }

      if (
        !Number.isFinite(
          parsedMinimum
        ) ||
        parsedMinimum < 0
      ) {
        setError(
          "Minimum order value cannot be negative."
        );

        return;
      }

      if (
        discountType ===
          "percentage" &&
        parsedDiscount > 100
      ) {
        setError(
          "Percentage discount cannot exceed 100%."
        );

        return;
      }

      if (!startAt) {
        setError(
          "Start date and time are required."
        );

        return;
      }

      if (!endAt) {
        setError(
          "End date and time are required."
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
        )
      ) {
        setError(
          "Invalid start date."
        );

        return;
      }

      if (
        Number.isNaN(
          end.getTime()
        )
      ) {
        setError(
          "Invalid end date."
        );

        return;
      }

      if (
        end <= start
      ) {
        setError(
          "End date must be after start date."
        );

        return;
      }

      // --------------------------------------------------------
      // MAX DISCOUNT
      // --------------------------------------------------------

      let parsedMaxDiscount:
        | number
        | undefined;

      if (
        discountType ===
        "percentage"
      ) {
        if (
          maxDiscount.trim()
        ) {
          parsedMaxDiscount =
            Number(
              maxDiscount
            );

          if (
            !Number.isFinite(
              parsedMaxDiscount
            ) ||
            parsedMaxDiscount <
              0
          ) {
            setError(
              "Maximum discount must be a valid positive number."
            );

            return;
          }
        }
      }

      // --------------------------------------------------------
      // PAYLOAD
      // --------------------------------------------------------

      const data:
        CreateOfferInput = {
        outletId,

        name:
          trimmedName,

        discountType,

        discountValue:
          parsedDiscount,

        minOrderValue:
          parsedMinimum,

        ...(discountType ===
          "percentage" &&
        parsedMaxDiscount !==
          undefined
          ? {
              maxDiscount:
                parsedMaxDiscount,
            }
          : {}),

        startAt:
          start.toISOString(),

        endAt:
          end.toISOString(),
      };

      try {
        setSaving(true);

        // ======================================================
        // UPDATE
        // ======================================================

        if (offer) {
          const updated =
                        await updateOffer(
                       offer._id,
                       data
                       );
          onSaved(updated);

          return;
        }

        // ======================================================
        // CREATE
        // ======================================================

        const created =
          await createOffer(
            data
          );

        onSaved(created);
      } catch (error) {
        console.error(
          "Offer save error:",
          error
        );

        setError(
          error instanceof Error
            ? error.message
            : isEditing
              ? "Failed to update offer"
              : "Failed to create offer"
        );
      } finally {
        setSaving(false);
      }
    };

  // ==========================================================
  // UI
  // ==========================================================

  return (
    <div className="fixed inset-0 z-50">
      {/* BACKDROP */}

      <button
        type="button"
        aria-label="Close offer form"
        onClick={onCancel}
        className="absolute inset-0 bg-black/40"
      />

      {/* PANEL */}

      <div className="absolute right-0 top-0 h-full w-full max-w-xl overflow-y-auto bg-white shadow-2xl">
        {/* HEADER */}

        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-400 bg-white px-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-pink-700">
              Offer Management
            </p>

            <h2 className="mt-1 text-xl font-bold text-zinc-950">
              {title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="rounded-xl border border-zinc-400 px-3 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-200 disabled:opacity-50"
          >
            Close
          </button>
        </div>

        {/* FORM */}

        <form
          onSubmit={
            handleSubmit
          }
          className="space-y-6 p-6"
        >
          {/* OUTLET */}

          <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4">
            <p className="text-sm font-semibold text-blue-900">
              Outlet
            </p>

            <p className="mt-1 text-sm text-blue-700">
              {offer?.outletId
                ? "This offer belongs to its existing outlet."
                : selectedOutletId
                  ? "This offer will be created for the currently selected outlet."
                  : "Select an outlet before creating an offer."}
            </p>

            {!offer &&
              !selectedOutletId && (
                <p className="mt-2 text-xs font-medium text-red-900">
                  No outlet selected.
                </p>
              )}
          </div>

          {/* NAME */}

          <div>
            <label
              htmlFor="offer-name"
              className="mb-2 block text-sm font-medium text-zinc-800"
            >
              Offer Name
            </label>

            <input
              id="offer-name"
              type="text"
              value={name}
              onChange={(
                event
              ) =>
                setName(
                  event.target.value
                )
              }
              placeholder="MAIN Test Offer"
              disabled={saving}
              className="w-full rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200 disabled:bg-zinc-200"
            />
          </div>

          {/* DISCOUNT TYPE */}

          <div>
            <label
              htmlFor="discount-type"
              className="mb-2 block text-sm font-medium text-zinc-800"
            >
              Discount Type
            </label>

            <select
              id="discount-type"
              value={
                discountType
              }
              onChange={(
                event
              ) =>
                setDiscountType(
                  event.target
                    .value as
                    | "flat"
                    | "percentage"
                )
              }
              disabled={saving}
              className="w-full rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200 disabled:bg-zinc-200"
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
              className="mb-2 block text-sm font-medium text-zinc-800"
            >
              Discount Value
            </label>

            <div className="relative">
              <input
                id="discount-value"
                type="number"
                min="0"
                step="0.01"
                value={
                  discountValue
                }
                onChange={(
                  event
                ) =>
                  setDiscountValue(
                    event.target
                      .value
                  )
                }
                placeholder={
                  discountType ===
                  "percentage"
                    ? "10"
                    : "50"
                }
                disabled={saving}
                className="w-full rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200 disabled:bg-zinc-200"
              />

              <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-zinc-500">
                {discountType ===
                "percentage"
                  ? "%"
                  : "₹"}
              </span>
            </div>
          </div>

          {/* MINIMUM ORDER */}

          <div>
            <label
              htmlFor="minimum-order"
              className="mb-2 block text-sm font-medium text-zinc-800"
            >
              Minimum Order Value
            </label>

            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-zinc-500">
                ₹
              </span>

              <input
                id="minimum-order"
                type="number"
                min="0"
                step="0.01"
                value={
                  minOrderValue
                }
                onChange={(
                  event
                ) =>
                  setMinOrderValue(
                    event.target
                      .value
                  )
                }
                placeholder="200"
                disabled={saving}
                className="w-full rounded-xl border border-zinc-400 px-8 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200 disabled:bg-zinc-200"
              />
            </div>
          </div>

          {/* MAX DISCOUNT */}

          {discountType ===
            "percentage" && (
            <div>
              <label
                htmlFor="max-discount"
                className="mb-2 block text-sm font-medium text-zinc-800"
              >
                Maximum Discount
                <span className="ml-1 text-xs font-normal text-zinc-500">
                  (optional)
                </span>
              </label>

              <div className="relative">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-zinc-500">
                  ₹
                </span>

                <input
                  id="max-discount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={
                    maxDiscount
                  }
                  onChange={(
                    event
                  ) =>
                    setMaxDiscount(
                      event.target
                        .value
                    )
                  }
                  placeholder="100"
                  disabled={saving}
                  className="w-full rounded-xl border border-zinc-400 px-8 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200 disabled:bg-zinc-200"
                />
              </div>
            </div>
          )}

          {/* DATE RANGE */}

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label
                htmlFor="offer-start"
                className="mb-2 block text-sm font-medium text-zinc-800"
              >
                Start
              </label>

              <input
                id="offer-start"
                type="datetime-local"
                value={
                  startAt
                }
                onChange={(
                  event
                ) =>
                  setStartAt(
                    event.target
                      .value
                  )
                }
                disabled={saving}
                className="w-full rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200 disabled:bg-zinc-200"
              />
            </div>

            <div>
              <label
                htmlFor="offer-end"
                className="mb-2 block text-sm font-medium text-zinc-800"
              >
                End
              </label>

              <input
                id="offer-end"
                type="datetime-local"
                value={
                  endAt
                }
                onChange={(
                  event
                ) =>
                  setEndAt(
                    event.target
                      .value
                  )
                }
                disabled={saving}
                className="w-full rounded-xl border border-zinc-400 px-4 py-3 text-sm outline-none focus:border-pink-600 focus:ring-2 focus:ring-pink-200 disabled:bg-zinc-200"
              />
            </div>
          </div>

          {/* ACTIVE */}

          {isEditing && (
            <div className="flex items-center justify-between rounded-2xl border border-zinc-400 bg-zinc-200 p-4">
              <div>
                <p className="text-sm font-semibold text-zinc-950">
                  Active
                </p>

                <p className="mt-1 text-xs text-zinc-600">
                  Enable or disable this
                  offer.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={active}
                onClick={() =>
                  setActive(
                    (current) =>
                      !current
                  )
                }
                disabled={saving}
                className={`relative h-7 w-12 rounded-full transition ${
                  active
                    ? "bg-pink-700"
                    : "bg-zinc-300"
                } disabled:opacity-50`}
              >
                <span
                  className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition ${
                    active
                      ? "left-6"
                      : "left-1"
                  }`}
                />
              </button>
            </div>
          )}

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
              onClick={
                onCancel
              }
              disabled={saving}
              className="rounded-xl border border-zinc-400 px-5 py-3 text-sm font-semibold text-zinc-800 hover:bg-zinc-200 disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={
                saving ||
                (!offer &&
                  !selectedOutletId)
              }
              className="rounded-xl bg-pink-700 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================
// DATETIME LOCAL HELPER
// ============================================================

function toDateTimeLocal(
  value: string
): string {
  const date =
    new Date(value);

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return "";
  }

  const pad =
    (number: number) =>
      String(number).padStart(
        2,
        "0"
      );

  return `${date.getFullYear()}-${pad(
    date.getMonth() + 1
  )}-${pad(
    date.getDate()
  )}T${pad(
    date.getHours()
  )}:${pad(
    date.getMinutes()
  )}`;
}