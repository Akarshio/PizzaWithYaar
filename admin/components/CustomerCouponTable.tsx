"use client";

import {
  FormEvent,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  createCustomerCoupon,
  deleteCustomerCoupon,
  getAdminMenu,
  getCustomerCoupons,
  toggleCustomerCoupon,
  updateCustomerCoupon,
  type CreateCustomerCouponInput,
  type CustomerCoupon,
  type MenuItem,
} from "@/lib/api";

import { useAdminOutlet } from "./AdminOutletProvider";
import CustomerCouponPushModal from "./CustomerCouponPushModal";

interface CustomerCouponFormProps {
  coupon?: CustomerCoupon | null;
  campaignChoices: CustomerCoupon[];
  menu: MenuItem[];
  menuLoading: boolean;
  outletId?: string | null;
  outletName?: string | null;
  isOwner: boolean;
  onSaved: (coupon: CustomerCoupon) => void;
  onCancel: () => void;
}

const toDateTimeLocal = (
  value?: string
): string => {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const pad = (number: number) =>
    String(number).padStart(2, "0");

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

const normalizeCategory = (
  value: string
): string =>
  value.trim().toLowerCase();

const uniqueCategories = (
  menu: MenuItem[]
): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of menu) {
    const category = item.category?.trim();

    if (!category) {
      continue;
    }

    const key = normalizeCategory(category);

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    result.push(category);
  }

  return result.sort((a, b) =>
    a.localeCompare(b)
  );
};

function ToggleRow({
  checked,
  label,
  onChange,
  disabled,
}: {
  checked: boolean;
  label: string;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-zinc-200 px-4 py-3 hover:bg-zinc-50">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) =>
          onChange(event.target.checked)
        }
        disabled={disabled}
        className="h-4 w-4 rounded border-zinc-300 accent-pink-600"
      />
      <span className="text-sm font-medium text-zinc-700">
        {label}
      </span>
    </label>
  );
}

function ChoiceList({
  items,
  selected,
  onToggle,
  emptyText,
  disabled,
}: {
  items: {
    id: string;
    label: string;
    sublabel?: string;
  }[];
  selected: string[];
  onToggle: (id: string) => void;
  emptyText: string;
  disabled?: boolean;
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-300 px-4 py-4 text-sm text-zinc-500">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-zinc-200 p-2">
      {items.map((item) => {
        const checked =
          selected.includes(item.id);

        return (
          <label
            key={item.id}
            className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2 hover:bg-zinc-50"
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={() =>
                onToggle(item.id)
              }
              disabled={disabled}
              className="mt-1 h-4 w-4 rounded border-zinc-300 accent-pink-600"
            />

            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-zinc-800">
                {item.label}
              </span>

              {item.sublabel ? (
                <span className="block truncate text-xs text-zinc-400">
                  {item.sublabel}
                </span>
              ) : null}
            </span>
          </label>
        );
      })}
    </div>
  );
}

function CustomerCouponForm({
  coupon,
  campaignChoices,
  menu,
  menuLoading,
  outletId,
  outletName,
  isOwner,
  onSaved,
  onCancel,
}: CustomerCouponFormProps) {
  const isEdit =
    Boolean(coupon);

  const needsPersistedOutletMenu = Boolean(
    coupon?.outletId && coupon.outletId !== outletId,
  );
  const [persistedOutletMenu, setPersistedOutletMenu] =
    useState<MenuItem[] | null>(null);
  const [persistedOutletMenuLoading, setPersistedOutletMenuLoading] =
    useState(false);
  const formMenu = needsPersistedOutletMenu
    ? persistedOutletMenu ?? []
    : menu;
  const formMenuLoading = needsPersistedOutletMenu
    ? persistedOutletMenuLoading
    : menuLoading;

  useEffect(() => {
    if (!needsPersistedOutletMenu || !coupon?.outletId) {
      setPersistedOutletMenu(null);
      setPersistedOutletMenuLoading(false);
      return;
    }
    let current = true;
    setPersistedOutletMenuLoading(true);
    void getAdminMenu(coupon.outletId)
      .then((data) => {
        if (current) {
          setPersistedOutletMenu(Array.isArray(data) ? data.filter((item) => item.active) : []);
        }
      })
      .catch((loadError) => {
        if (current) {
          setPersistedOutletMenu([]);
          setError(loadError instanceof Error ? loadError.message : "Failed to load the coupon's saved outlet menu");
        }
      })
      .finally(() => {
        if (current) setPersistedOutletMenuLoading(false);
      });
    return () => { current = false; };
  }, [coupon?.outletId, needsPersistedOutletMenu]);

  const [code, setCode] =
    useState("");

  const [couponScope, setCouponScope] =
    useState<"specific_outlet" | "all_outlets">("specific_outlet");

  const [sharedCampaignId, setSharedCampaignId] =
    useState("");

  const [name, setName] =
    useState("");

  const [type, setType] =
    useState<"new_user" | "normal">(
      "normal"
    );

  const [discountType, setDiscountType] =
    useState<
      "flat" | "percentage"
    >("flat");

  const [discountValue, setDiscountValue] =
    useState("");

  const [minOrderValue, setMinOrderValue] =
    useState("");

  const [maxDiscount, setMaxDiscount] =
    useState("");

  const [startAt, setStartAt] =
    useState("");

  const [endAt, setEndAt] =
    useState("");

  const [totalUsageLimit, setTotalUsageLimit] =
    useState("");

  const [perCustomerLimit, setPerCustomerLimit] =
    useState("1");

  const [active, setActive] =
    useState(true);

  const [showInCouponList, setShowInCouponList] =
    useState(true);

  const [restoresOnCancellation, setRestoresOnCancellation] =
    useState(false);

  const [pushNotificationEnabled, setPushNotificationEnabled] =
    useState(false);

  const [pushNotificationTitle, setPushNotificationTitle] =
    useState("");

  const [pushNotificationBody, setPushNotificationBody] =
    useState("");

  const [selectedProducts, setSelectedProducts] =
    useState<string[]>([]);

  const [selectedCategories, setSelectedCategories] =
    useState<string[]>([]);

  const [excludedProducts, setExcludedProducts] =
    useState<string[]>([]);

  const [excludedCategories, setExcludedCategories] =
    useState<string[]>([]);

  const [productSearch, setProductSearch] =
    useState("");

  const [excludedProductSearch, setExcludedProductSearch] =
    useState("");

  const [categorySearch, setCategorySearch] =
    useState("");

  const [excludedCategorySearch, setExcludedCategorySearch] =
    useState("");

  const [saving, setSaving] =
    useState(false);

  const [error, setError] =
    useState<string | null>(
      null
    );

  useEffect(() => {
    if (!coupon) {
      setCode("");
      setCouponScope("specific_outlet");
      setSharedCampaignId("");
      setName("");
      setType("normal");
      setDiscountType("flat");
      setDiscountValue("");
      setMinOrderValue("");
      setMaxDiscount("");
      setStartAt("");
      setEndAt("");
      setTotalUsageLimit("");
      setPerCustomerLimit("1");
      setActive(true);
      setShowInCouponList(true);
      setRestoresOnCancellation(false);
      setPushNotificationEnabled(false);
      setPushNotificationTitle("");
      setPushNotificationBody("");

      setSelectedProducts([]);
      setSelectedCategories([]);
      setExcludedProducts([]);
      setExcludedCategories([]);

      setProductSearch("");
      setExcludedProductSearch("");
      setCategorySearch("");
      setExcludedCategorySearch("");

      setError(null);
      return;
    }

    const savedScope = coupon.scope ?? (coupon.outletId ? "specific_outlet" : "all_outlets");
    const isLegacyGlobal = coupon.scope === undefined && !coupon.outletId;
    setCode(coupon.code);
    setCouponScope(savedScope);
    setSharedCampaignId(coupon.campaignId ?? coupon.id);
    setName(coupon.name);
    setType(coupon.type);
    setDiscountType(coupon.discountType);
    setDiscountValue(
      String(coupon.discountValue)
    );
    setMinOrderValue(
      String(coupon.minOrderValue)
    );
    setMaxDiscount(
      coupon.maxDiscount !==
        undefined &&
      coupon.maxDiscount !== null
        ? String(coupon.maxDiscount)
        : ""
    );
    setStartAt(
      toDateTimeLocal(coupon.startAt)
    );
    setEndAt(
      toDateTimeLocal(coupon.endAt)
    );
    setTotalUsageLimit(
      coupon.totalUsageLimit !==
        undefined &&
      coupon.totalUsageLimit !== null
        ? String(coupon.totalUsageLimit)
        : ""
    );
    setPerCustomerLimit(
      String(coupon.perCustomerLimit)
    );
    setActive(coupon.active);
    setShowInCouponList(coupon.showInCouponList !== false);
    setRestoresOnCancellation(
      coupon.restoresOnCancellation
    );
    setPushNotificationEnabled(coupon.pushNotificationEnabled === true);
    setPushNotificationTitle(coupon.pushNotificationTitle ?? "");
    setPushNotificationBody(coupon.pushNotificationBody ?? "");

    setSelectedProducts(
      isLegacyGlobal || savedScope === "specific_outlet"
        ? coupon.selectedProducts ?? []
        : coupon.selectedProductKeys ?? []
    );
    setSelectedCategories(
      coupon.selectedCategories ?? []
    );
    setExcludedProducts(
      isLegacyGlobal || savedScope === "specific_outlet"
        ? coupon.excludedItems?.products ?? []
        : coupon.excludedProductKeys ?? []
    );
    setExcludedCategories(
      coupon.excludedItems?.categories ??
        []
    );

    setProductSearch("");
    setExcludedProductSearch("");
    setCategorySearch("");
    setExcludedCategorySearch("");

    setError(null);
  }, [coupon]);

  const legacyGlobalCoupon = Boolean(
    coupon && (coupon.legacyGlobal === true || (coupon.scope === undefined && !coupon.outletId))
  );
  const usesGlobalProductKeys = couponScope === "all_outlets" && !legacyGlobalCoupon;
  const menuItemsMissingGlobalKey = formMenu.filter((item) => item.active && !item.globalProductKey).length;

  const handleScopeChange = (nextScope: "specific_outlet" | "all_outlets") => {
    if (nextScope === couponScope) return;
    setCouponScope(nextScope);
    // Product identifiers use different domains in the two modes. Clear them
    // on a mode switch so outlet IDs can never be mistaken for global keys.
    setSelectedProducts([]);
    setExcludedProducts([]);
    setProductSearch("");
    setExcludedProductSearch("");
    setSharedCampaignId("__separate__");
  };

  const categories = useMemo(
    () =>
      uniqueCategories(formMenu),
    [formMenu]
  );

  const matchingCampaignChoices = useMemo(() => {
    const normalizedCode = code.trim().toUpperCase();
    if (!normalizedCode || isEdit) return [];
    if (couponScope === "all_outlets") return [];
    const matched = campaignChoices
      .filter((item) => item.code.trim().toUpperCase() === normalizedCode)
      .filter((item) => item.scope !== "all_outlets" || item.legacyGlobal === true)
      .filter((item) => (item.outletId ?? null) !== (outletId ?? null));
    const byCampaign = new Map<string, CustomerCoupon[]>();
    for (const item of matched) {
      const campaignId = item.campaignId || item.id;
      const group = byCampaign.get(campaignId) ?? [];
      group.push(item);
      byCampaign.set(campaignId, group);
    }
    return [...byCampaign.entries()].map(([campaignId, configs]) => {
      // Prefer the global config as the representative when this campaign
      // includes one; it carries the historical compatibility default.
      const representative = configs.find((item) => !item.outletId) ?? configs[0];
      return {
        campaignId,
        code: representative.code,
        name: representative.name,
        outletId: representative.outletId ?? null,
      };
    });
  }, [campaignChoices, code, isEdit, outletId, couponScope]);

  useEffect(() => {
    if (isEdit || sharedCampaignId === "__separate__") return;
    const currentChoiceExists = matchingCampaignChoices.some((choice) => choice.campaignId === sharedCampaignId);
    if (sharedCampaignId && currentChoiceExists) return;
    // Preserve historical sharing by default when adding a specific-outlet
    // configuration to an existing legacy/global coupon. A new All Outlets
    // coupon starts its own canonical campaign identity.
    const globalChoice = couponScope === "specific_outlet"
      ? matchingCampaignChoices.find((choice) => choice.outletId === null)
      : undefined;
    setSharedCampaignId(globalChoice?.campaignId ?? "__separate__");
  }, [matchingCampaignChoices, isEdit, sharedCampaignId, couponScope]);

  const filteredProducts =
    useMemo(() => {
      const query =
        productSearch
          .trim()
          .toLowerCase();

      return formMenu
        .filter((item) => {
          if (couponScope === "all_outlets" && !legacyGlobalCoupon && !item.globalProductKey) return false;
          if (!query) return true;
          return item.name.toLowerCase().includes(query) || item.category.toLowerCase().includes(query) ||
            (item.globalProductKey ?? "").toLowerCase().includes(query);
        })
        .map((item) => ({
          id: couponScope === "all_outlets" && !legacyGlobalCoupon
            ? String(item.globalProductKey).trim().toLowerCase()
            : item._id,
          label: item.name,
          sublabel: couponScope === "all_outlets" && !legacyGlobalCoupon
            ? `${item.category} · ${item.globalProductKey}`
            : item.category,
        }));
    }, [
      formMenu,
      productSearch,
      couponScope,
      legacyGlobalCoupon,
    ]);

  const filteredExcludedProducts =
    useMemo(() => {
      const query =
        excludedProductSearch
          .trim()
          .toLowerCase();

      return formMenu
        .filter((item) => {
          if (couponScope === "all_outlets" && !legacyGlobalCoupon && !item.globalProductKey) return false;
          if (!query) return true;
          return item.name.toLowerCase().includes(query) || item.category.toLowerCase().includes(query) ||
            (item.globalProductKey ?? "").toLowerCase().includes(query);
        })
        .map((item) => ({
          id: couponScope === "all_outlets" && !legacyGlobalCoupon
            ? String(item.globalProductKey).trim().toLowerCase()
            : item._id,
          label: item.name,
          sublabel: couponScope === "all_outlets" && !legacyGlobalCoupon
            ? `${item.category} · ${item.globalProductKey}`
            : item.category,
        }));
    }, [
      formMenu,
      excludedProductSearch,
      couponScope,
      legacyGlobalCoupon,
    ]);

  const filteredCategories =
    useMemo(() => {
      const query =
        categorySearch
          .trim()
          .toLowerCase();

      return categories
        .filter(
          (category) =>
            !query ||
            category
              .toLowerCase()
              .includes(query)
        )
        .map((category) => ({
          id: category,
          label: category,
        }));
    }, [
      categories,
      categorySearch,
    ]);

  const filteredExcludedCategories =
    useMemo(() => {
      const query =
        excludedCategorySearch
          .trim()
          .toLowerCase();

      return categories
        .filter(
          (category) =>
            !query ||
            category
              .toLowerCase()
              .includes(query)
        )
        .map((category) => ({
          id: category,
          label: category,
        }));
    }, [
      categories,
      excludedCategorySearch,
    ]);

  const toggleId = (
    current: string[],
    id: string
  ): string[] =>
    current.includes(id)
      ? current.filter(
          (value) => value !== id
        )
      : [...current, id];

  const handleSubmit =
    async (
      event: FormEvent<HTMLFormElement>
    ) => {
      event.preventDefault();
      setError(null);

      const cleanCode =
        code.trim().toUpperCase();

      const cleanName =
        name.trim();

      const discount =
        Number(discountValue);

      const minimum =
        Number(minOrderValue);

      const maximumDiscount =
        maxDiscount.trim()
          ? Number(maxDiscount)
          : undefined;

      const usageLimit =
        totalUsageLimit.trim()
          ? Number(totalUsageLimit)
          : null;

      const customerLimit =
        Number(perCustomerLimit);

      if (!cleanCode) {
        setError(
          "Coupon code is required."
        );
        return;
      }

      if (couponScope === "specific_outlet" && !(coupon?.outletId ?? outletId)) {
        setError("Select an outlet before creating a Specific Outlet coupon.");
        return;
      }
      if (couponScope === "all_outlets" && !isOwner) {
        setError("Only the owner can create an All Outlets coupon.");
        return;
      }

      if (!cleanName) {
        setError(
          "Coupon name is required."
        );
        return;
      }

      if (
        !Number.isFinite(discount) ||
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
        !Number.isFinite(minimum) ||
        minimum < 0
      ) {
        setError(
          "Minimum order value cannot be negative."
        );
        return;
      }

      if (
        maximumDiscount !==
          undefined &&
        (
          !Number.isFinite(
            maximumDiscount
          ) ||
          maximumDiscount < 0
        )
      ) {
        setError(
          "Maximum discount cannot be negative."
        );
        return;
      }

      if (
        usageLimit !== null &&
        (
          !Number.isFinite(
            usageLimit
          ) ||
          usageLimit < 1
        )
      ) {
        setError(
          "Total usage limit must be at least 1."
        );
        return;
      }

      if (
        !Number.isFinite(
          customerLimit
        ) ||
        customerLimit < 1
      ) {
        setError(
          "Per-customer limit must be at least 1."
        );
        return;
      }

      if (!startAt || !endAt) {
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

      if (start >= end) {
        setError(
          "Start date must be before end date."
        );
        return;
      }

      const data:
        CreateCustomerCouponInput = {
        // Campaign selection is a create-time decision. Existing coupon edits
        // must preserve the persisted campaign identity and historical usage.
        ...(!coupon
          ? sharedCampaignId && sharedCampaignId !== "__separate__"
            ? { campaignId: sharedCampaignId }
            : { separateCampaign: true }
          : {}),
        ...(!coupon || !legacyGlobalCoupon ? { scope: couponScope } : {}),
        code: cleanCode,
        name: cleanName,
        type,

        outletId: coupon
          ? coupon.outletId ?? null
          : couponScope === "all_outlets" ? null : outletId ?? null,

        discountType,

        discountValue:
          discount,

        minOrderValue:
          minimum,

        ...(discountType ===
          "percentage" &&
        maximumDiscount !==
          undefined
          ? {
              maxDiscount:
                maximumDiscount,
            }
          : {}),

        startAt:
          start.toISOString(),

        endAt:
          end.toISOString(),

        totalUsageLimit:
          usageLimit,

        perCustomerLimit:
          customerLimit,

        active,

        showInCouponList,

        pushNotificationEnabled,
        pushNotificationTitle: pushNotificationTitle.trim() || null,
        pushNotificationBody: pushNotificationBody.trim() || null,

        restoresOnCancellation,

        selectedProducts: usesGlobalProductKeys ? [] : [...selectedProducts],
        selectedProductKeys: usesGlobalProductKeys ? [...selectedProducts] : [],
        excludedProductKeys: usesGlobalProductKeys ? [...excludedProducts] : [],

        selectedCategories:
          [...selectedCategories],

        excludedItems: {
          products: usesGlobalProductKeys ? [] : [...excludedProducts],

          categories:
            [...excludedCategories],
        },
      };

      try {
        setSaving(true);

        const saved =
          coupon
            ? await updateCustomerCoupon(
                coupon.id,
                data
              )
            : await createCustomerCoupon(
                data
              );

        onSaved(saved);
      } catch (saveError) {
        console.error(
          "Customer coupon save error:",
          saveError
        );

        setError(
          saveError instanceof Error
            ? saveError.message
            : "Failed to save customer coupon"
        );
      } finally {
        setSaving(false);
      }
    };

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close customer coupon form"
        onClick={onCancel}
        className="absolute inset-0 bg-black/40"
      />

      <div className="absolute right-0 top-0 h-full w-full max-w-2xl overflow-y-auto bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-200 bg-white px-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-pink-600">
              Customer Coupon Management
            </p>

            <h2 className="mt-1 text-xl font-bold text-zinc-900">
              {isEdit
                ? "Edit Customer Coupon"
                : "Add Customer Coupon"}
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
          onSubmit={handleSubmit}
          className="space-y-6 p-6"
        >
          {/* BASIC */}

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="customer-coupon-code"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                Coupon Code
              </label>

              <input
                id="customer-coupon-code"
                value={code}
                onChange={(event) =>
                  setCode(
                    event.target.value
                  )
                }
                placeholder="WELCOME50"
                className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm uppercase outline-none focus:border-pink-500"
              />
            </div>

            <div>
              <label
                htmlFor="customer-coupon-name"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                Coupon Name
              </label>

              <input
                id="customer-coupon-name"
                value={name}
                onChange={(event) =>
                  setName(
                    event.target.value
                  )
                }
                placeholder="Welcome Offer"
                className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500"
              />
            </div>
          </div>

          {isEdit ? (
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-600">
              <p className="font-semibold text-zinc-800">Coupon Scope</p>
              <p className="mt-1 font-medium">{couponScope === "all_outlets" ? "All Outlets" : `Specific Outlet — ${coupon?.outletName ?? outletName ?? coupon?.outletId ?? "Saved outlet"}`}</p>
              <p className="mt-2 font-semibold text-zinc-800">Shared campaign</p>
              <p className="mt-1 break-all">{coupon?.campaignId ?? coupon?.id}</p>
              <p className="mt-1 text-xs">Scope, campaign identity and saved outlet are locked while editing to protect historical customer eligibility and redemptions.</p>
              {legacyGlobalCoupon ? <p className="mt-2 text-xs text-amber-700">This is a legacy global coupon. Its existing product-ID targeting is being preserved; new All Outlets coupons use shared global product keys.</p> : null}
            </div>
          ) : (
            <div className="rounded-xl border border-zinc-200 p-4">
              <label htmlFor="customer-coupon-scope" className="mb-2 block text-sm font-medium text-zinc-700">Coupon Scope</label>
              {isOwner ? (
                <select
                  id="customer-coupon-scope"
                  value={couponScope}
                  onChange={(event) => handleScopeChange(event.target.value as "specific_outlet" | "all_outlets")}
                  className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
                >
                  <option value="specific_outlet">Specific Outlet</option>
                  <option value="all_outlets">All Outlets</option>
                </select>
              ) : (
                <p className="rounded-xl bg-zinc-50 px-4 py-3 text-sm font-medium text-zinc-700">Specific Outlet</p>
              )}
              {couponScope === "specific_outlet" ? (
                <p className="mt-2 text-xs text-zinc-500">Saved outlet: {outletName ?? outletId ?? "Select an outlet"}. This coupon is only valid at this outlet.</p>
              ) : (
                <p className="mt-2 text-xs text-zinc-500">This coupon is available across all current and future outlets. Product targeting uses explicitly linked shared global product keys.</p>
              )}
            </div>
          )}

          {!isEdit && matchingCampaignChoices.length > 0 ? (
            <div>
              <label htmlFor="customer-coupon-campaign" className="mb-2 block text-sm font-medium text-zinc-700">
                Share Campaign Usage (optional)
              </label>
              <select
                id="customer-coupon-campaign"
                value={sharedCampaignId}
                onChange={(event) => setSharedCampaignId(event.target.value)}
                className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
              >
                <option value="__separate__">Create a separate campaign</option>
                {matchingCampaignChoices.map((choice) => (
                  <option key={choice.campaignId} value={choice.campaignId}>
                    {choice.code} — {choice.name} ({choice.outletId ? `outlet ${choice.outletId.slice(0, 8)}` : "global coupon"})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-zinc-500">Choose an existing same-code Specific Outlet campaign only when these outlet configurations should share one aggregate usage and customer limit. All Outlets coupons always use one global campaign identity.</p>
            </div>
          ) : null}

          {/* TYPE */}

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="customer-coupon-type"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                Coupon Type
              </label>

              <select
                id="customer-coupon-type"
                value={type}
                onChange={(event) =>
                  setType(
                    event.target.value as
                      | "new_user"
                      | "normal"
                  )
                }
                className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
              >
                <option value="normal">
                  Common
                </option>

                <option value="new_user">
                  New User
                </option>
              </select>
            </div>

            <div>
              <label
                htmlFor="customer-coupon-discount-type"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                Discount Type
              </label>

              <select
                id="customer-coupon-discount-type"
                value={discountType}
                onChange={(event) =>
                  setDiscountType(
                    event.target.value as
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
          </div>

          {/* DISCOUNT */}

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="customer-coupon-discount"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                Discount Value
              </label>

              <input
                id="customer-coupon-discount"
                type="number"
                min="0"
                step="0.01"
                value={discountValue}
                onChange={(event) =>
                  setDiscountValue(
                    event.target.value
                  )
                }
                placeholder={
                  discountType ===
                  "percentage"
                    ? "20"
                    : "50"
                }
                className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500"
              />
            </div>

            <div>
              <label
                htmlFor="customer-coupon-minimum"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                Minimum Order Value
              </label>

              <input
                id="customer-coupon-minimum"
                type="number"
                min="0"
                step="0.01"
                value={minOrderValue}
                onChange={(event) =>
                  setMinOrderValue(
                    event.target.value
                  )
                }
                placeholder="300"
                className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500"
              />
            </div>
          </div>

          {/* MAX DISCOUNT */}

          {discountType ===
            "percentage" && (
            <div>
              <label
                htmlFor="customer-coupon-max"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                Maximum Discount
              </label>

              <input
                id="customer-coupon-max"
                type="number"
                min="0"
                step="0.01"
                value={maxDiscount}
                onChange={(event) =>
                  setMaxDiscount(
                    event.target.value
                  )
                }
                placeholder="200"
                className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500"
              />

              <p className="mt-1 text-xs text-zinc-400">
                Optional. Used only for percentage coupons.
              </p>
            </div>
          )}

          {/* LIMITS */}

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="customer-coupon-total-limit"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                Total Usage Limit
              </label>

              <input
                id="customer-coupon-total-limit"
                type="number"
                min="1"
                step="1"
                value={totalUsageLimit}
                onChange={(event) =>
                  setTotalUsageLimit(
                    event.target.value
                  )
                }
                placeholder="100"
                className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500"
              />

              <p className="mt-1 text-xs text-zinc-400">
                Leave blank for no total limit.
              </p>
            </div>

            <div>
              <label
                htmlFor="customer-coupon-per-customer"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                Per Customer Limit
              </label>

              <input
                id="customer-coupon-per-customer"
                type="number"
                min="1"
                step="1"
                value={perCustomerLimit}
                onChange={(event) =>
                  setPerCustomerLimit(
                    event.target.value
                  )
                }
                className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500"
              />
            </div>
          </div>

          {/* DATES */}

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="customer-coupon-start"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                Start
              </label>

              <input
                id="customer-coupon-start"
                type="datetime-local"
                value={startAt}
                onChange={(event) =>
                  setStartAt(
                    event.target.value
                  )
                }
                className="w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm outline-none focus:border-pink-500"
              />
            </div>

            <div>
              <label
                htmlFor="customer-coupon-end"
                className="mb-2 block text-sm font-medium text-zinc-700"
              >
                End
              </label>

              <input
                id="customer-coupon-end"
                type="datetime-local"
                value={endAt}
                onChange={(event) =>
                  setEndAt(
                    event.target.value
                  )
                }
                className="w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm outline-none focus:border-pink-500"
              />
            </div>
          </div>

          {/* TARGETING */}

          <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4">
            <div className="mb-4">
              <p className="text-sm font-semibold text-zinc-900">
                Coupon Targeting
              </p>

              <p className="mt-1 text-xs leading-5 text-zinc-500">
                Exactly three targeting controls are stored:
                selected products, selected categories, and
                excluded items. Exclusions always win over selections.
                When both selection lists are empty, all items are
                eligible unless excluded.
              </p>
            </div>

            {usesGlobalProductKeys && menuItemsMissingGlobalKey > 0 ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              {menuItemsMissingGlobalKey} active item(s) in the selected outlet do not have a Shared Global Product Key and cannot be used in cross-outlet product targeting. Assign the same key to equivalent products in every outlet from Menu Management.
            </p>
          ) : null}

          {/* SELECTED PRODUCTS */}

            <div className="space-y-3">
              <div>
                <p className="text-sm font-semibold text-zinc-800">
                  Selected Products
                </p>

                <p className="mt-1 text-xs text-zinc-400">
                  A cart item matches when its product is selected.
                </p>
              </div>

              <input
                value={productSearch}
                onChange={(event) =>
                  setProductSearch(
                    event.target.value
                  )
                }
                placeholder="Search products..."
                className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
              />

              <ChoiceList
                items={filteredProducts}
                selected={selectedProducts}
                onToggle={(id) =>
                  setSelectedProducts(
                    (current) =>
                      toggleId(
                        current,
                        id
                      )
                  )
                }
                emptyText={
                  formMenuLoading
                    ? "Loading products..."
                    : "No products available."
                }
                disabled={
                  formMenuLoading
                }
              />

              <p className="text-xs text-zinc-400">
                {selectedProducts.length} selected
              </p>
            </div>

            {/* SELECTED CATEGORIES */}

            <div className="mt-6 space-y-3">
              <div>
                <p className="text-sm font-semibold text-zinc-800">
                  Selected Categories
                </p>

                <p className="mt-1 text-xs text-zinc-400">
                  A cart item also matches when its category is selected.
                </p>
              </div>

              <input
                value={categorySearch}
                onChange={(event) =>
                  setCategorySearch(
                    event.target.value
                  )
                }
                placeholder="Search categories..."
                className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
              />

              <ChoiceList
                items={filteredCategories}
                selected={selectedCategories}
                onToggle={(id) =>
                  setSelectedCategories(
                    (current) =>
                      toggleId(
                        current,
                        id
                      )
                  )
                }
                emptyText={
                  formMenuLoading
                    ? "Loading categories..."
                    : "No categories available."
                }
                disabled={
                  formMenuLoading
                }
              />

              <p className="text-xs text-zinc-400">
                {selectedCategories.length} selected
              </p>
            </div>

            {/* EXCLUDED ITEMS */}

            <div className="mt-6 border-t border-zinc-200 pt-6">
              <p className="text-sm font-semibold text-zinc-900">
                Excluded Items
              </p>

              <p className="mt-1 text-xs leading-5 text-zinc-400">
                Anything excluded here never receives the coupon,
                even when it matches a selected product/category.
              </p>

              {/* EXCLUDED PRODUCTS */}

              <div className="mt-4 space-y-3">
                <p className="text-sm font-semibold text-zinc-800">
                  Excluded Products
                </p>

                <input
                  value={excludedProductSearch}
                  onChange={(event) =>
                    setExcludedProductSearch(
                      event.target.value
                    )
                  }
                  placeholder="Search products to exclude..."
                  className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
                />

                <ChoiceList
                  items={
                    filteredExcludedProducts
                  }
                  selected={
                    excludedProducts
                  }
                  onToggle={(id) =>
                    setExcludedProducts(
                      (current) =>
                        toggleId(
                          current,
                          id
                        )
                    )
                  }
                  emptyText={
                    formMenuLoading
                      ? "Loading products..."
                      : "No products available."
                  }
                  disabled={
                    formMenuLoading
                  }
                />

                <p className="text-xs text-zinc-400">
                  {excludedProducts.length} excluded
                </p>
              </div>

              {/* EXCLUDED CATEGORIES */}

              <div className="mt-5 space-y-3">
                <p className="text-sm font-semibold text-zinc-800">
                  Excluded Categories
                </p>

                <input
                  value={excludedCategorySearch}
                  onChange={(event) =>
                    setExcludedCategorySearch(
                      event.target.value
                    )
                  }
                  placeholder="Search categories to exclude..."
                  className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
                />

                <ChoiceList
                  items={
                    filteredExcludedCategories
                  }
                  selected={
                    excludedCategories
                  }
                  onToggle={(id) =>
                    setExcludedCategories(
                      (current) =>
                        toggleId(
                          current,
                          id
                        )
                    )
                  }
                  emptyText={
                    formMenuLoading
                      ? "Loading categories..."
                      : "No categories available."
                  }
                  disabled={
                    formMenuLoading
                  }
                />

                <p className="text-xs text-zinc-400">
                  {excludedCategories.length} excluded
                </p>
              </div>
            </div>
          </div>

          {/* OPTIONS */}

          <div className="space-y-3">
            <ToggleRow
              checked={active}
              label="Coupon is active"
              onChange={setActive}
              disabled={saving}
            />

            <ToggleRow
              checked={showInCouponList}
              label="Show in customer coupon list"
              onChange={setShowInCouponList}
              disabled={saving}
            />

            <ToggleRow
              checked={
                restoresOnCancellation
              }
              label="Restore usage on cancellation"
              onChange={
                setRestoresOnCancellation
              }
              disabled={saving}
            />

            <ToggleRow
              checked={pushNotificationEnabled}
              label="Enable promotional push notification for this coupon"
              onChange={setPushNotificationEnabled}
              disabled={saving}
            />

            {pushNotificationEnabled ? (
              <div className="space-y-3 rounded-xl border border-pink-100 bg-pink-50/40 p-4">
                <div>
                  <label
                    htmlFor="customer-coupon-push-title"
                    className="mb-2 block text-sm font-medium text-zinc-700"
                  >
                    Push title
                  </label>
                  <input
                    id="customer-coupon-push-title"
                    value={pushNotificationTitle}
                    onChange={(event) => setPushNotificationTitle(event.target.value)}
                    maxLength={80}
                    placeholder={`${name || "Coupon"} 🎉`}
                    disabled={saving}
                    className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="customer-coupon-push-body"
                    className="mb-2 block text-sm font-medium text-zinc-700"
                  >
                    Push message
                  </label>
                  <textarea
                    id="customer-coupon-push-body"
                    value={pushNotificationBody}
                    onChange={(event) => setPushNotificationBody(event.target.value)}
                    maxLength={240}
                    rows={3}
                    placeholder={`Use code ${code || "COUPON"} on your next order.`}
                    disabled={saving}
                    className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
                  />
                </div>

                <p className="text-xs text-zinc-500">
                  Saving this option only enables the Push action. It does not send a notification automatically.
                </p>
              </div>
            ) : null}
          </div>

          {/* ERROR */}

          {error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          ) : null}

          {/* ACTIONS */}

          <div className="flex justify-end gap-3 border-t border-zinc-200 pt-5">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="rounded-xl border border-zinc-300 px-5 py-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={
                saving ||
                formMenuLoading
              }
              className="rounded-xl bg-pink-600 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving
                ? "Saving..."
                : isEdit
                  ? "Save Changes"
                  : "Create Coupon"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function CustomerCouponTable() {
  const {
    outletId,
    selectedOutlet,
    loading: outletLoading,
    isOwner,
  } = useAdminOutlet();

  const [coupons, setCoupons] =
    useState<CustomerCoupon[]>([]);

  const [menu, setMenu] =
    useState<MenuItem[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [menuLoading, setMenuLoading] =
    useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const [notice, setNotice] =
    useState<string | null>(null);

  const [search, setSearch] =
    useState("");

  const [typeFilter, setTypeFilter] =
    useState<
      "all" | "new_user" | "normal"
    >("all");

  const [statusFilter, setStatusFilter] =
    useState<
      "all" | "active" | "inactive"
    >("all");

  const [showForm, setShowForm] =
    useState(false);

  const [editingCoupon, setEditingCoupon] =
    useState<CustomerCoupon | null>(
      null
    );

  const [savingStatus, setSavingStatus] =
    useState<string | null>(null);

  const [deletingId, setDeletingId] =
    useState<string | null>(null);

  const [pushCoupon, setPushCoupon] =
    useState<CustomerCoupon | null>(null);

  const loadCoupons =
    async (): Promise<void> => {
      try {
        setLoading(true);
        setError(null);

        const data =
          await getCustomerCoupons();

        setCoupons(data);
      } catch (loadError) {
        console.error(
          "Customer coupons load error:",
          loadError
        );

        setError(
          loadError instanceof Error
            ? loadError.message
            : "Failed to load customer coupons"
        );
      } finally {
        setLoading(false);
      }
    };

  const loadMenu =
    async (): Promise<void> => {
      try {
        setMenuLoading(true);

        const data =
          await getAdminMenu(
            outletId ??
              undefined
          );

        setMenu(
          Array.isArray(data)
            ? data.filter(
                (item) =>
                  item.active
              )
            : []
        );
      } catch (menuError) {
        console.error(
          "Customer coupon menu load error:",
          menuError
        );

        setMenu([]);

        setError(
          menuError instanceof Error
            ? menuError.message
            : "Failed to load menu for coupon targeting"
        );
      } finally {
        setMenuLoading(false);
      }
    };

  useEffect(() => {
    if (outletLoading) {
      return;
    }

    void loadCoupons();
    void loadMenu();
  }, [
    outletId,
    outletLoading,
  ]);

  const filteredCoupons =
    useMemo(() => {
      const query =
        search
          .trim()
          .toLowerCase();

      return coupons.filter(
        (coupon) => {
          const matchesSearch =
            !query ||
            coupon.code
              .toLowerCase()
              .includes(query) ||
            coupon.name
              .toLowerCase()
              .includes(query);

          const matchesType =
            typeFilter ===
              "all" ||
            coupon.type ===
              typeFilter;

          const matchesStatus =
            statusFilter ===
              "all" ||
            (
              statusFilter ===
              "active"
                ? coupon.active
                : !coupon.active
            );

          return (
            matchesSearch &&
            matchesType &&
            matchesStatus
          );
        }
      );
    }, [
      coupons,
      search,
      typeFilter,
      statusFilter,
    ]);

  const openAdd =
    () => {
      setEditingCoupon(null);
      setShowForm(true);
      setError(null);
      setNotice(null);
    };

  const openEdit =
    (
      coupon: CustomerCoupon
    ) => {
      setEditingCoupon(
        coupon
      );
      setShowForm(true);
      setError(null);
      setNotice(null);
    };

  const handleSaved =
    (
      saved: CustomerCoupon
    ) => {
      setCoupons(
        (current) => {
          const exists =
            current.some(
              (coupon) =>
                coupon.id ===
                saved.id
            );

          if (exists) {
            return current.map(
              (coupon) =>
                coupon.id ===
                saved.id
                  ? saved
                  : coupon
            );
          }

          return [
            saved,
            ...current,
          ];
        }
      );

      setShowForm(false);
      setEditingCoupon(null);
    };

  const handleToggle =
    async (
      coupon: CustomerCoupon
    ): Promise<void> => {
      try {
        setSavingStatus(
          coupon.id
        );

        const updated =
          await toggleCustomerCoupon(
            coupon.id,
            !coupon.active
          );

        setCoupons(
          (current) =>
            current.map(
              (item) =>
                item.id ===
                updated.id
                  ? updated
                  : item
            )
        );
      } catch (toggleError) {
        console.error(
          "Customer coupon status error:",
          toggleError
        );

        setError(
          toggleError instanceof Error
            ? toggleError.message
            : "Failed to update customer coupon status"
        );
      } finally {
        setSavingStatus(
          null
        );
      }
    };

  const handleDelete =
    async (
      coupon: CustomerCoupon
    ): Promise<void> => {
      const confirmed =
        window.confirm(
          `Delete "${coupon.code}" permanently?`
        );

      if (!confirmed) {
        return;
      }

      try {
        setDeletingId(
          coupon.id
        );

        await deleteCustomerCoupon(
          coupon.id
        );

        setCoupons(
          (current) =>
            current.filter(
              (item) =>
                item.id !==
                coupon.id
            )
        );
      } catch (deleteError) {
        console.error(
          "Customer coupon delete error:",
          deleteError
        );

        setError(
          deleteError instanceof Error
            ? deleteError.message
            : "Failed to delete customer coupon"
        );
      } finally {
        setDeletingId(
          null
        );
      }
    };

  const targetingText =
    (
      coupon: CustomerCoupon
    ): string => {
      const productCount =
        (coupon.selectedProducts?.length ?? 0) + (coupon.selectedProductKeys?.length ?? 0);

      const categoryCount =
        coupon.selectedCategories
          ?.length ?? 0;

      const excludedProductCount =
        (coupon.excludedItems?.products?.length ?? 0) + (coupon.excludedProductKeys?.length ?? 0);

      const excludedCategoryCount =
        coupon.excludedItems
          ?.categories?.length ?? 0;

      if (
        productCount === 0 &&
        categoryCount === 0 &&
        excludedProductCount === 0 &&
        excludedCategoryCount === 0
      ) {
        return "All items";
      }

      const selections =
        [];

      if (productCount > 0) {
        selections.push(
          `${productCount} product${
            productCount === 1
              ? ""
              : "s"
          }`
        );
      }

      if (categoryCount > 0) {
        selections.push(
          `${categoryCount} categor${
            categoryCount === 1
              ? "y"
              : "ies"
          }`
        );
      }

      const exclusions =
        [];

      if (excludedProductCount > 0) {
        exclusions.push(
          `${excludedProductCount} product${
            excludedProductCount === 1
              ? ""
              : "s"
          }`
        );
      }

      if (excludedCategoryCount > 0) {
        exclusions.push(
          `${excludedCategoryCount} categor${
            excludedCategoryCount === 1
              ? "y"
              : "ies"
          }`
        );
      }

      if (
        selections.length > 0 &&
        exclusions.length > 0
      ) {
        return `Selected: ${selections.join(
          ", "
        )} • Excluded: ${exclusions.join(
          ", "
        )}`;
      }

      if (
        selections.length > 0
      ) {
        return `Selected: ${selections.join(
          ", "
        )}`;
      }

      return `Excluded: ${exclusions.join(
        ", "
      )}`;
    };

  if (
    outletLoading ||
    loading
  ) {
    return (
      <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-zinc-500">
        Loading customer coupons...
      </div>
    );
  }

  if (
    error &&
    coupons.length === 0
  ) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6">
        <p className="font-semibold text-red-700">
          Failed to load customer coupons
        </p>

        <p className="mt-1 text-sm text-red-600">
          {error}
        </p>

        <button
          type="button"
          onClick={() => {
            void loadCoupons();
            void loadMenu();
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
      {/* SEARCH / FILTERS */}

      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="grid gap-4 lg:grid-cols-[1fr_auto_auto_auto] lg:items-end">
          <div>
            <label
              htmlFor="customer-coupon-search"
              className="mb-2 block text-sm font-medium text-zinc-700"
            >
              Search coupon
            </label>

            <input
              id="customer-coupon-search"
              value={search}
              onChange={(event) =>
                setSearch(
                  event.target.value
                )
              }
              placeholder="Search by code or name..."
              className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm outline-none focus:border-pink-500"
            />
          </div>

          <div>
            <label
              htmlFor="customer-coupon-type-filter"
              className="mb-2 block text-sm font-medium text-zinc-700"
            >
              Type
            </label>

            <select
              id="customer-coupon-type-filter"
              value={typeFilter}
              onChange={(event) =>
                setTypeFilter(
                  event.target.value as
                    | "all"
                    | "new_user"
                    | "normal"
                )
              }
              className="rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
            >
              <option value="all">
                All
              </option>
              <option value="normal">
                Common
              </option>
              <option value="new_user">
                New User
              </option>
            </select>
          </div>

          <div>
            <label
              htmlFor="customer-coupon-status-filter"
              className="mb-2 block text-sm font-medium text-zinc-700"
            >
              Status
            </label>

            <select
              id="customer-coupon-status-filter"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(
                  event.target.value as
                    | "all"
                    | "active"
                    | "inactive"
                )
              }
              className="rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm outline-none focus:border-pink-500"
            >
              <option value="all">
                All
              </option>
              <option value="active">
                Active
              </option>
              <option value="inactive">
                Inactive
              </option>
            </select>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                void loadCoupons();
                void loadMenu();
              }}
              className="rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              Refresh
            </button>

            <button
              type="button"
              onClick={openAdd}
              className="rounded-xl bg-pink-600 px-5 py-3 text-sm font-semibold text-white hover:bg-pink-700"
            >
              + Add Coupon
            </button>
          </div>
        </div>
      </div>

      {/* TABLE */}

      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
        <div className="border-b border-zinc-200 px-6 py-5">
          <h2 className="text-lg font-bold text-zinc-900">
            Customer Coupons
          </h2>

          <p className="mt-1 text-sm text-zinc-500">
            {filteredCoupons.length} coupons
          </p>
        </div>

        {notice ? (
          <div className="border-b border-emerald-200 bg-emerald-50 px-6 py-3 text-sm text-emerald-700">
            {notice}
          </div>
        ) : null}

        {error ? (
          <div className="border-b border-red-200 bg-red-50 px-6 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}

        {filteredCoupons.length ===
        0 ? (
          <div className="p-10 text-center">
            <p className="font-semibold text-zinc-800">
              No customer coupons found.
            </p>

            <p className="mt-1 text-sm text-zinc-500">
              Create your first customer coupon.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1280px] text-left">
              <thead className="bg-zinc-50">
                <tr>
                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Coupon
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Scope
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Type
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Discount
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Minimum
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Targeting
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Validity
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Usage
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Status
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Customer List
                  </th>

                  <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-zinc-100">
                {filteredCoupons.map(
                  (coupon) => (
                    <tr
                      key={
                        coupon.id
                      }
                      className="hover:bg-zinc-50"
                    >
                      <td className="px-6 py-5">
                        <p className="font-semibold text-zinc-900">
                          {coupon.code}
                        </p>

                        <p className="mt-1 text-sm text-zinc-500">
                          {coupon.name}
                        </p>
                      </td>

                      <td className="px-6 py-5">
                        {(coupon.scope ?? (coupon.outletId ? "specific_outlet" : "all_outlets")) === "all_outlets" ? (
                          <span className="inline-flex rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700">All Outlets</span>
                        ) : (
                          <>
                            <span className="inline-flex rounded-full bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-700">Specific Outlet</span>
                            <p className="mt-1 text-xs text-zinc-500">{coupon.outletName ?? coupon.outletId ?? "Outlet unavailable"}</p>
                          </>
                        )}
                      </td>

                      <td className="px-6 py-5">
                        {coupon.type ===
                        "new_user" ? (
                          <span className="inline-flex rounded-full bg-pink-100 px-3 py-1 text-xs font-semibold text-pink-700">
                            New User
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-700">
                            Common
                          </span>
                        )}
                      </td>

                      <td className="px-6 py-5">
                        <p className="font-bold text-zinc-900">
                          {coupon.discountType ===
                          "percentage"
                            ? `${coupon.discountValue}% OFF`
                            : `₹${coupon.discountValue} OFF`}
                        </p>

                        {coupon.discountType ===
                          "percentage" &&
                        coupon.maxDiscount !==
                          undefined &&
                        coupon.maxDiscount !==
                          null ? (
                          <p className="mt-1 text-xs text-zinc-400">
                            Max ₹
                            {
                              coupon.maxDiscount
                            }
                          </p>
                        ) : null}
                      </td>

                      <td className="px-6 py-5 text-sm text-zinc-700">
                        ₹
                        {
                          coupon.minOrderValue
                        }
                      </td>

                      <td className="max-w-[300px] px-6 py-5">
                        <p className="text-sm text-zinc-700">
                          {targetingText(
                            coupon
                          )}
                        </p>
                      </td>

                      <td className="px-6 py-5">
                        <p className="text-sm text-zinc-700">
                          {new Date(
                            coupon.startAt
                          ).toLocaleString(
                            "en-IN",
                            {
                              dateStyle:
                                "medium",
                              timeStyle:
                                "short",
                            }
                          )}
                        </p>

                        <p className="mt-1 text-xs text-zinc-400">
                          to{" "}
                          {new Date(
                            coupon.endAt
                          ).toLocaleString(
                            "en-IN",
                            {
                              dateStyle:
                                "medium",
                              timeStyle:
                                "short",
                            }
                          )}
                        </p>
                      </td>

                      <td className="px-6 py-5 text-sm text-zinc-700">
                        {coupon.campaignUsageReconciled === true &&
                        typeof coupon.campaignUsedCount === "number" ? (
                          <>
                            {coupon.campaignUsedCount}
                            {" / "}
                            {coupon.campaignUsageLimit ?? "∞"}
                            <p className="mt-1 text-xs text-zinc-400">
                              Campaign-wide uses
                            </p>
                          </>
                        ) : (
                          <p className="text-xs font-medium text-amber-700">
                            Reconciliation required
                          </p>
                        )}

                        <p className="mt-1 text-xs text-zinc-400">
                          Per customer (this config):{" "}
                          {coupon.perCustomerLimit}
                        </p>
                      </td>

                      <td className="px-6 py-5">
                        {coupon.active ? (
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
                        {coupon.showInCouponList !== false ? (
                          <span className="inline-flex rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700">
                            Visible
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-600">
                            Hidden
                          </span>
                        )}
                      </td>

                      <td className="px-6 py-5">
                        <div className="flex flex-wrap gap-2">
                          {isOwner && coupon.pushNotificationEnabled ? (
                            <button
                              type="button"
                              onClick={() => setPushCoupon(coupon)}
                              className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-semibold text-white hover:bg-pink-700"
                            >
                              Send Push
                            </button>
                          ) : null}

                          <button
                            type="button"
                            onClick={() =>
                              openEdit(
                                coupon
                              )
                            }
                            className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            disabled={
                              savingStatus ===
                              coupon.id
                            }
                            onClick={() => {
                              void handleToggle(
                                coupon
                              );
                            }}
                            className={[
                              "rounded-xl px-4 py-2 text-sm font-semibold",
                              coupon.active
                                ? "border border-red-200 text-red-600 hover:bg-red-50"
                                : "bg-emerald-600 text-white hover:bg-emerald-700",
                              savingStatus ===
                              coupon.id
                                ? "opacity-50"
                                : "",
                            ].join(
                              " "
                            )}
                          >
                            {savingStatus ===
                            coupon.id
                              ? "Saving..."
                              : coupon.active
                                ? "Deactivate"
                                : "Activate"}
                          </button>

                          <button
                            type="button"
                            disabled={
                              deletingId ===
                              coupon.id
                            }
                            onClick={() => {
                              void handleDelete(
                                coupon
                              );
                            }}
                            className="rounded-xl border border-red-200 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            {deletingId ===
                            coupon.id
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

      {showForm ? (
        <CustomerCouponForm
          coupon={
            editingCoupon
          }
          campaignChoices={coupons}
          menu={menu}
          menuLoading={
            menuLoading
          }
          outletId={
            outletId
          }
          outletName={selectedOutlet?.name ?? null}
          isOwner={isOwner}
          onSaved={
            handleSaved
          }
          onCancel={() => {
            setShowForm(false);
            setEditingCoupon(
              null
            );
          }}
        />
      ) : null}

      {pushCoupon ? (
        <CustomerCouponPushModal
          coupon={pushCoupon}
          onClose={() => setPushCoupon(null)}
          onSent={(message) => {
            setPushCoupon(null);
            setError(null);
            setNotice(message);
          }}
        />
      ) : null}
    </div>
  );
}
