"use client";

import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  deleteOffer,
  getOffers,
  toggleOffer,
  type Offer,
} from "@/lib/api";

import OfferForm from "./OfferForm";
import { useAdminOutlet } from "./AdminOutletProvider";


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
      dateStyle:
        "medium",
      timeStyle:
        "short",
    }
  );
};


const discountText = (
  offer: Offer
): string => {

  if (
    offer.discountType ===
    "percentage"
  ) {
    return `${offer.discountValue}% OFF`;
  }

  return `₹${offer.discountValue} OFF`;
};


export default function OffersTable() {
  const { outletId, loading: outletLoading } = useAdminOutlet();

  const [
    offers,
    setOffers,
  ] = useState<Offer[]>([]);


  const [
    loading,
    setLoading,
  ] = useState(true);


  const [
    error,
    setError,
  ] = useState<string | null>(
    null
  );


  const [
    search,
    setSearch,
  ] = useState("");


  const [
    showForm,
    setShowForm,
  ] = useState(false);


  const [
    editingOffer,
    setEditingOffer,
  ] = useState<Offer | null>(
    null
  );


  const [
    savingStatus,
    setSavingStatus,
  ] = useState<string | null>(
    null
  );


  const [
    deletingId,
    setDeletingId,
  ] = useState<string | null>(
    null
  );


  const loadOffers =
    async (): Promise<void> => {

      try {

        setLoading(true);
        setError(null);

        const data =
          await getOffers(outletId);

        setOffers(data);

      } catch (error) {

        console.error(
          "Offers load error:",
          error
        );

        setError(
          error instanceof Error
            ? error.message
            : "Failed to load offers"
        );

      } finally {

        setLoading(false);
      }
    };


  useEffect(() => {
    if (outletLoading) return;
    void loadOffers();
  }, [outletId, outletLoading]);


  const filteredOffers =
    useMemo(() => {

      const query =
        search
          .trim()
          .toLowerCase();

      if (!query) {
        return offers;
      }

      return offers.filter(
        (offer) =>
          offer.name
            .toLowerCase()
            .includes(query)
      );

    }, [
      offers,
      search,
    ]);


  const openAdd =
    () => {

      setEditingOffer(null);
      setShowForm(true);
      setError(null);
    };


  const openEdit =
    (offer: Offer) => {

      setEditingOffer(
        offer
      );

      setShowForm(true);
      setError(null);
    };


  const handleSaved =
    (saved: Offer) => {

      setOffers(
        (current) => {

          const exists =
            current.some(
              (offer) =>
                offer._id ===
                saved._id
            );

          if (exists) {

            return current.map(
              (offer) =>
                offer._id ===
                saved._id
                  ? saved
                  : offer
            );
          }

          return [
            saved,
            ...current,
          ];
        }
      );

      setShowForm(false);
      setEditingOffer(null);
    };


  const handleToggle =
    async (
      offer: Offer
    ): Promise<void> => {

      try {

        setSavingStatus(
          offer._id
        );

        const updated =
          await toggleOffer(
            offer._id,
            !offer.active,
            offer.outletId ?? outletId ?? ""
          );

        setOffers(
          (current) =>
            current.map(
              (item) =>
                item._id ===
                updated._id
                  ? updated
                  : item
            )
        );

      } catch (error) {

        console.error(
          "Offer status error:",
          error
        );

        setError(
          error instanceof Error
            ? error.message
            : "Failed to update offer status"
        );

      } finally {

        setSavingStatus(
          null
        );
      }
    };


  const handleDelete =
    async (
      offer: Offer
    ): Promise<void> => {

      const confirmed =
        window.confirm(
          `Delete "${offer.name}" permanently?`
        );

      if (!confirmed) {
        return;
      }

      try {

        setDeletingId(
          offer._id
        );

        await deleteOffer(
          offer._id,
          offer.outletId ?? outletId ?? ""
        );

        setOffers(
          (current) =>
            current.filter(
              (item) =>
                item._id !==
                offer._id
            )
        );

      } catch (error) {

        console.error(
          "Offer delete error:",
          error
        );

        setError(
          error instanceof Error
            ? error.message
            : "Failed to delete offer"
        );

      } finally {

        setDeletingId(
          null
        );
      }
    };


  if (outletLoading || loading) {

    return (
      <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-zinc-500">
        Loading offers...
      </div>
    );
  }


  if (
    error &&
    offers.length === 0
  ) {

    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6">

        <p className="font-semibold text-red-700">
          Failed to load offers
        </p>

        <p className="mt-1 text-sm text-red-600">
          {error}
        </p>

        <button
          type="button"
          onClick={() => {
            void loadOffers();
          }}
          className="mt-4 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white"
        >
          Retry
        </button>

      </div>
    );
  }


  return (
    <div className="space-y-5">

      {/* SEARCH */}

      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">

        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">

          <div className="flex-1">

            <label
              htmlFor="offer-search"
              className="mb-2 block text-sm font-medium text-zinc-700"
            >
              Search offer
            </label>

            <input
              id="offer-search"
              value={
                search
              }
              onChange={(event) =>
                setSearch(
                  event.target
                    .value
                )
              }
              placeholder="Search by offer name..."
              className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500"
            />

          </div>


          <div className="flex gap-2">

            <button
              type="button"
              onClick={() => {
                void loadOffers();
              }}
              className="rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              Refresh
            </button>


            <button
              type="button"
              onClick={
                openAdd
              }
              className="rounded-xl bg-pink-600 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-700"
            >
              + Add Offer
            </button>

          </div>

        </div>

      </div>


      {/* TABLE */}

      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">

        <div className="border-b border-zinc-200 px-6 py-5">

          <h2 className="text-lg font-bold text-zinc-900">
            Offers
          </h2>

          <p className="mt-1 text-sm text-zinc-500">
            {filteredOffers.length} offers
          </p>

        </div>


        {filteredOffers.length ===
        0 ? (

          <div className="p-10 text-center">

            <p className="font-semibold text-zinc-800">
              No offers found.
            </p>

            <p className="mt-1 text-sm text-zinc-500">
              Create your first offer.
            </p>

          </div>

        ) : (

          <div className="overflow-x-auto">

            <table className="w-full min-w-[1100px] text-left">

              <thead className="bg-zinc-50">

                <tr>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Offer
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Discount
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Minimum
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Validity
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Status
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Actions
                  </th>

                </tr>

              </thead>


              <tbody className="divide-y divide-zinc-100">

                {filteredOffers.map(
                  (offer) => (

                    <tr
                      key={
                        offer._id
                      }
                      className="hover:bg-zinc-50"
                    >

                      <td className="px-6 py-5">

                        <p className="font-semibold text-zinc-900">
                          {
                            offer.name
                          }
                        </p>

                        {offer.discountType ===
                          "percentage" &&
                          offer.maxDiscount !==
                            undefined && (

                            <p className="mt-1 text-xs text-zinc-500">
                              Max ₹
                              {
                                offer.maxDiscount
                              }
                            </p>

                          )}

                      </td>


                      <td className="px-6 py-5">

                        <p className="font-bold text-zinc-900">
                          {
                            discountText(
                              offer
                            )
                          }
                        </p>

                      </td>


                      <td className="px-6 py-5 text-sm text-zinc-700">

                        ₹
                        {
                          offer.minOrderValue
                        }

                      </td>


                      <td className="px-6 py-5">

                        <p className="text-sm text-zinc-700">
                          {
                            formatDate(
                              offer.startAt
                            )
                          }
                        </p>

                        <p className="mt-1 text-xs text-zinc-400">
                          to{" "}
                          {
                            formatDate(
                              offer.endAt
                            )
                          }
                        </p>

                      </td>


                      <td className="px-6 py-5">

                        {offer.active ? (

                          <span className="inline-flex rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                            Active
                          </span>

                        ) : (

                          <span className="inline-flex rounded-full bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-600">
                            Inactive
                          </span>

                        )}

                      </td>


                      <td className="px-6 py-5">

                        <div className="flex flex-wrap gap-2">

                          <button
                            type="button"
                            onClick={() => {
                              openEdit(
                                offer
                              );
                            }}
                            className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                          >
                            Edit
                          </button>


                          <button
                            type="button"
                            disabled={
                              savingStatus ===
                              offer._id
                            }
                            onClick={() => {
                              void handleToggle(
                                offer
                              );
                            }}
                            className={[
                              "rounded-xl px-4 py-2 text-sm font-semibold",
                              offer.active
                                ? "border border-red-200 text-red-600 hover:bg-red-50"
                                : "bg-emerald-600 text-white hover:bg-emerald-700",
                              savingStatus ===
                              offer._id
                                ? "opacity-50"
                                : "",
                            ].join(" ")}
                          >
                            {savingStatus ===
                            offer._id
                              ? "Saving..."
                              : offer.active
                                ? "Deactivate"
                                : "Activate"}
                          </button>


                          <button
                            type="button"
                            disabled={
                              deletingId ===
                              offer._id
                            }
                            onClick={() => {
                              void handleDelete(
                                offer
                              );
                            }}
                            className="rounded-xl border border-red-200 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            {deletingId ===
                            offer._id
                              ? "Deleting..."
                              : "Delete"}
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


      {/* FORM */}

      {showForm && (

        <OfferForm
          offer={
            editingOffer
          }
          outletId={
            outletId ??
            editingOffer?.outletId
          }
          onSaved={
            handleSaved
          }
          onCancel={() => {
            setShowForm(false);
            setEditingOffer(
              null
            );
          }}
        />

      )}

    </div>
  );
}