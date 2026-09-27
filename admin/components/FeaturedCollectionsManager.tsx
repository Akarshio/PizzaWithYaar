'use client';

import {
  type ReactNode,
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  createFeaturedCollection,
  deleteFeaturedCollection,
  getFeaturedCollectionAddOns,
  getFeaturedCollectionMenu,
  getFeaturedCollections,
  getFeaturedCollectionSettings,
  type CollectionPromotionConfig,
  type CollectionPromotionItemSelector,
  type CollectionPromotionType,
  type FeaturedCollection,
  type FeaturedCollectionInput,
  type FeaturedCollectionSettings,
  type FeaturedCollectionAdminAddOn,
  updateFeaturedCollection,
  updateFeaturedCollectionSettings,
  uploadFeaturedCollectionImage,
  previewFeaturedCollectionPromotion,
} from '@/lib/featuredCollectionsApi';
import { useAdminOutlet } from './AdminOutletProvider';

type MenuItem = Awaited<ReturnType<typeof getFeaturedCollectionMenu>>[number];

type Tier = NonNullable<CollectionPromotionConfig['tiers']>[number];

const PROMOTION_TYPES: Array<{ value: CollectionPromotionType; label: string }> = [
  { value: 'percentage', label: 'Percentage off' },
  { value: 'flat', label: 'Flat amount off' },
  { value: 'bogo', label: 'Buy 1 Get 1 Free' },
  { value: 'buy_x_get_y_free', label: 'Buy X Get Y Free' },
  { value: 'buy_x_get_y_discount', label: 'Buy X Get Y at discount' },
  { value: 'second_item_percentage', label: '2nd item percentage off' },
  { value: 'nth_item_free', label: 'Nth item free' },
  { value: 'nth_item_percentage', label: 'Nth item percentage off' },
  { value: 'fixed_combo_price', label: 'Fixed combo price' },
  { value: 'mix_match_fixed_price', label: 'Mix & match fixed price' },
  { value: 'any_x_fixed_price', label: 'Any X for fixed price' },
  { value: 'free_addon', label: 'Free add-on' },
  { value: 'discounted_addon', label: 'Discounted add-on' },
  { value: 'spend_threshold_free_item', label: 'Spend threshold → free item' },
  { value: 'spend_threshold_flat', label: 'Spend threshold → flat off' },
  { value: 'spend_threshold_percentage', label: 'Spend threshold → percentage off' },
  { value: 'tiered_percentage', label: 'Tiered percentage' },
  { value: 'tiered_flat', label: 'Tiered flat' },
  { value: 'quantity_percentage', label: 'Quantity percentage' },
  { value: 'quantity_flat', label: 'Quantity flat' },
];

const inputClass =
  'w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-950 outline-none focus:border-pink-500 focus:ring-2 focus:ring-pink-100';

const promotionStatus = (promotion: FeaturedCollection['promotion']) => {
  if (!promotion) return 'NO PROMOTION';
  if (!promotion.enabled) return 'PAUSED';
  const now = Date.now();
  const starts = promotion.startsAt ? new Date(promotion.startsAt).getTime() : null;
  const ends = promotion.endsAt ? new Date(promotion.endsAt).getTime() : null;
  if (ends != null && Number.isFinite(ends) && now > ends) return 'EXPIRED';
  if (starts != null && Number.isFinite(starts) && now < starts) return 'SCHEDULED';
  return 'ACTIVE';
};

const SCHEDULE_DAYS = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
];

const defaultSchedule = () => ({
  timezone: 'Asia/Kolkata',
  daysOfWeek: [1, 2, 3, 4, 5],
  timeWindows: [{ start: '18:00', end: '22:00' }],
});

const defaultPromotionConfig = (type: CollectionPromotionType): CollectionPromotionConfig => {
  switch (type) {
    case 'percentage':
      return { discountValue: 20 };
    case 'flat':
      return { discountValue: 100 };
    case 'bogo':
      return {};
    case 'buy_x_get_y_free':
      return { buyQuantity: 1, getQuantity: 1 };
    case 'buy_x_get_y_discount':
      return { buyQuantity: 1, getQuantity: 1, getDiscountPercentage: 50 };
    case 'second_item_percentage':
      return { discountValue: 50 };
    case 'nth_item_free':
      return { nth: 2, rewardSelection: { mode: 'cheapest' } };
    case 'nth_item_percentage':
      return { nth: 2, discountValue: 50, rewardSelection: { mode: 'cheapest' } };
    case 'fixed_combo_price':
      return { bundleQuantity: 2, fixedPrice: 499, bundleItems: [] };
    case 'mix_match_fixed_price':
    case 'any_x_fixed_price':
      return { bundleQuantity: 2, fixedPrice: 499, bundleItems: [] };
    case 'free_addon':
      return { addonIds: [], addonMaxQuantity: 1 };
    case 'discounted_addon':
      return { addonIds: [], addonDiscountPercentage: 50, addonMaxQuantity: 1 };
    case 'spend_threshold_free_item':
      return { thresholdAmount: 499, rewardQuantity: 1 };
    case 'spend_threshold_flat':
      return { thresholdAmount: 499, discountValue: 100, thresholdBasis: 'collection' };
    case 'spend_threshold_percentage':
      return { thresholdAmount: 499, discountValue: 20, thresholdBasis: 'collection' };
    case 'tiered_percentage':
      return { tiers: [{ threshold: 499, discountType: 'percentage', discountValue: 10 }] };
    case 'tiered_flat':
      return { tiers: [{ threshold: 499, discountType: 'flat', discountValue: 50 }] };
    case 'quantity_percentage':
      return { minQuantity: 2, discountValue: 10 };
    case 'quantity_flat':
      return { minQuantity: 2, discountValue: 100 };
    default:
      return {};
  }
};

const emptyPromotion = () => ({
  name: '',
  type: 'percentage' as CollectionPromotionType,
  enabled: true,
  config: defaultPromotionConfig('percentage'),
});

const emptyForm = (): FeaturedCollectionInput => ({
  id: '',
  name: '',
  description: '',
  displayOrder: 0,
  showOnHome: true,
  active: true,
  productIds: [],
  promotion: emptyPromotion(),
});

const selectorKey = (selector: CollectionPromotionItemSelector) =>
  `${selector.itemId}:${(selector.variants ?? []).join('|').toLowerCase()}`;

const sameItemSelector = (a: CollectionPromotionItemSelector, b: CollectionPromotionItemSelector) =>
  String(a.itemId) === String(b.itemId);

function SelectorBuilder({
  label,
  helper,
  menu,
  value,
  onChange,
  slotCount,
  allowDuplicateItems = false,
}: {
  label: string;
  helper: string;
  menu: MenuItem[];
  value: CollectionPromotionItemSelector[];
  onChange: (next: CollectionPromotionItemSelector[]) => void;
  slotCount?: number;
  allowDuplicateItems?: boolean;
}) {
  const [addId, setAddId] = useState('');

  const addSelector = (itemId: string) => {
    if (!itemId) return;
    if (!allowDuplicateItems && value.some((entry) => entry.itemId === itemId)) {
      setAddId('');
      return;
    }
    onChange([...value, { itemId, variants: [] }]);
    setAddId('');
  };

  const updateSelectorAt = (index: number, patch: Partial<CollectionPromotionItemSelector>) => {
    onChange(
      value.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, ...patch } : entry,
      ),
    );
  };

  const toggleVariant = (itemIndex: number, item: MenuItem, variantName: string) => {
    const current = value[itemIndex];
    if (!current) return;
    const currentVariants = current.variants ?? [];
    const nextVariants = currentVariants.some(
      (variant) => variant.toLowerCase() === variantName.toLowerCase(),
    )
      ? currentVariants.filter(
          (variant) => variant.toLowerCase() !== variantName.toLowerCase(),
        )
      : [...currentVariants, variantName];
    updateSelectorAt(itemIndex, {
      variants: nextVariants,
    });
  };

  return (
    <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-bold text-zinc-950">{label}</p>
          <p className="mt-1 text-[11px] leading-4 text-zinc-500">{helper}</p>
        </div>
        {slotCount !== undefined ? (
          <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${value.length === slotCount ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
            {value.length}/{slotCount} slots
          </span>
        ) : null}
      </div>

      <select
        className={`${inputClass} mt-3`}
        value={addId}
        onChange={(event) => addSelector(event.target.value)}
      >
        <option value="">Add a product…</option>
        {menu
          .filter((item) => allowDuplicateItems || !value.some((entry) => entry.itemId === item._id))
          .map((item) => (
            <option key={item._id} value={item._id}>
              {item.name} · {item.category}
            </option>
          ))}
      </select>

      <div className="mt-3 space-y-2">
        {value.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 px-3 py-4 text-center text-[11px] text-zinc-500">
            No products selected. Empty means this rule can use the collection scope by itself only where the promotion type allows it.
          </div>
        ) : null}

        {value.map((selector, selectorIndex) => {
          const item = menu.find((candidate) => candidate._id === selector.itemId);
          if (!item) return null;
          const selectedVariants = selector.variants ?? [];
          const allVariants = selectedVariants.length === 0;

          return (
            <div key={`${selectorKey(selector)}:${selectorIndex}`} className="rounded-xl border border-zinc-200 bg-white p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-zinc-900">{item.name}</p>
                  <p className="text-[11px] text-zinc-500">{item.category}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onChange(value.filter((_, entryIndex) => entryIndex !== selectorIndex))}
                  className="rounded-lg border border-red-200 px-2 py-1 text-[10px] font-semibold text-red-700"
                >
                  Remove
                </button>
              </div>

              <label className="mt-3 flex items-center gap-2 text-[11px] font-semibold text-zinc-700">
                <input
                  type="checkbox"
                  checked={allVariants}
                  onChange={(event) =>
                    updateSelectorAt(selectorIndex, {
                      variants: event.target.checked ? [] : [item.variants[0]?.name].filter(Boolean) as string[],
                    })
                  }
                />
                All variants
              </label>

              {!allVariants ? (
                <div className="mt-2">
                  <div className="mb-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => updateSelectorAt(selectorIndex, { variants: item.variants.map((variant) => variant.name) })}
                      className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-zinc-700"
                    >
                      Select all variants
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSelectorAt(selectorIndex, { variants: [] })}
                      className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-zinc-700"
                    >
                      All variants
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                  {item.variants.map((variant) => (
                    <label
                      key={`${item._id}-${variant.name}`}
                      className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-[10px] font-semibold text-zinc-700"
                    >
                      <input
                        type="checkbox"
                        checked={selectedVariants.some(
                          (value) => value.toLowerCase() === variant.name.toLowerCase(),
                        )}
                        onChange={() => toggleVariant(selectorIndex, item, variant.name)}
                      />
                      {variant.name} · ₹{variant.price}
                    </label>
                  ))}
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-[10px] text-zinc-500">Every active variant of this product is eligible.</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TierBuilder({
  menu,
  tiers,
  onChange,
}: {
  menu: MenuItem[];
  tiers: Tier[];
  onChange: (next: Tier[]) => void;
}) {
  const updateTier = (index: number, patch: Partial<Tier>) => {
    onChange(
      tiers.map((tier, tierIndex) =>
        tierIndex === index ? { ...tier, ...patch } : tier,
      ),
    );
  };

  return (
    <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-zinc-950">Promotion tiers</p>
          <p className="mt-1 text-[11px] text-zinc-500">Higher thresholds win. Each tier can also optionally award a free item.</p>
        </div>
        <button
          type="button"
          onClick={() => onChange([...tiers, { threshold: 0, discountValue: 0 }])}
          className="rounded-lg bg-zinc-950 px-3 py-1.5 text-[10px] font-semibold text-white"
        >
          Add tier
        </button>
      </div>

      <div className="mt-3 space-y-3">
        {tiers.map((tier, index) => {
          const rewardItem = menu.find((item) => item._id === tier.freeItemId);
          return (
            <div key={`tier-${index}`} className="rounded-xl border border-zinc-200 bg-white p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold text-zinc-600">Threshold</span>
                  <input
                    className={inputClass}
                    type="number"
                    min="0"
                    value={tier.threshold ?? 0}
                    onChange={(event) => updateTier(index, { threshold: Number(event.target.value) })}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold text-zinc-600">Discount value</span>
                  <input
                    className={inputClass}
                    type="number"
                    min="0"
                    value={tier.discountValue ?? 0}
                    onChange={(event) => updateTier(index, { discountValue: Number(event.target.value) })}
                  />
                </label>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold text-zinc-600">Discount type</span>
                  <select
                    className={inputClass}
                    value={tier.discountType ?? undefined}
                    onChange={(event) => updateTier(index, { discountType: event.target.value as Tier['discountType'] })}
                  >
                    <option value="percentage">Percentage</option>
                    <option value="flat">Flat amount</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold text-zinc-600">Free quantity</span>
                  <input
                    className={inputClass}
                    type="number"
                    min="1"
                    value={tier.freeQuantity ?? ''}
                    onChange={(event) => updateTier(index, { freeQuantity: event.target.value ? Number(event.target.value) : undefined })}
                  />
                </label>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold text-zinc-600">Optional free item</span>
                  <select
                    className={inputClass}
                    value={tier.freeItemId ?? ''}
                    onChange={(event) => updateTier(index, {
                      freeItemId: event.target.value || undefined,
                      rewardVariant: undefined,
                    })}
                  >
                    <option value="">No free item</option>
                    {menu.map((item) => (
                      <option key={item._id} value={item._id}>{item.name}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold text-zinc-600">Reward variant</span>
                  <select
                    className={inputClass}
                    disabled={!rewardItem}
                    value={tier.rewardVariant ?? ''}
                    onChange={(event) => updateTier(index, { rewardVariant: event.target.value || undefined })}
                  >
                    <option value="">Auto · cheapest active variant</option>
                    {rewardItem?.variants.map((variant) => (
                      <option key={variant.name} value={variant.name}>{variant.name} · ₹{variant.price}</option>
                    ))}
                  </select>
                </label>
              </div>

              <button
                type="button"
                onClick={() => onChange(tiers.filter((_, tierIndex) => tierIndex !== index))}
                className="mt-3 rounded-lg border border-red-200 px-2.5 py-1.5 text-[10px] font-semibold text-red-700"
              >
                Remove tier
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}



type BuilderSectionId =
  | 'scope'
  | 'products'
  | 'offerType'
  | 'offerRules'
  | 'reward'
  | 'eligibility'
  | 'schedule'
  | 'usage'
  | 'stacking'
  | 'priority'
  | 'preview'
  | 'save';

function BuilderSection({
  id,
  number,
  title,
  summary,
  description,
  activeSection,
  onToggle,
  children,
}: {
  id: BuilderSectionId;
  number: number;
  title: string;
  summary: string;
  description?: string;
  activeSection: BuilderSectionId;
  onToggle: (id: BuilderSectionId) => void;
  children: ReactNode;
}) {
  const open = activeSection === id;

  return (
    <section className={`overflow-hidden rounded-2xl border bg-white transition-shadow ${open ? 'border-zinc-300 shadow-sm' : 'border-zinc-200'}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onToggle(id)}
        className="flex w-full items-center gap-3 px-4 py-4 text-left hover:bg-zinc-50"
      >
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${open ? 'bg-zinc-950 text-white' : 'bg-zinc-100 text-zinc-600'}`}>
          {number}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-zinc-950">{title}</span>
            {!open && summary ? <span className="truncate text-[11px] font-medium text-zinc-500">{summary}</span> : null}
          </span>
          {open && description ? <span className="mt-1 block text-[11px] leading-4 text-zinc-500">{description}</span> : null}
        </span>
        <span className={`text-lg leading-none text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`}>⌄</span>
      </button>
      {open ? <div className="border-t border-zinc-100 p-4 sm:p-5">{children}</div> : null}
    </section>
  );
}

function promotionHelp(type: CollectionPromotionType) {
  switch (type) {
    case 'percentage': return 'Discount every eligible variant by the configured percentage.';
    case 'flat': return 'One collection-level flat discount. Example: ₹750 subtotal → ₹650 after ₹100 OFF.';
    case 'bogo': return 'The cheapest eligible unit in each buy/get pair becomes free.';
    case 'buy_x_get_y_free': return 'Use separate Buy and Get selectors when the qualifying and reward variants differ.';
    case 'buy_x_get_y_discount': return 'Define Buy and Get variants separately, then choose the Get discount percentage.';
    case 'fixed_combo_price': return 'Choose one selector for every fixed combo slot. The selected slots form the exact bundle.';
    case 'mix_match_fixed_price': return 'Any configured eligible items can fill the bundle.';
    case 'any_x_fixed_price': return 'Any X eligible units pay the configured fixed price.';
    case 'spend_threshold_free_item': return 'Cross a spend threshold and receive a configured product/variant for free.';
    case 'tiered_percentage': return 'The highest threshold reached determines the discount tier.';
    case 'tiered_flat': return 'The highest threshold reached determines the flat discount tier.';
    default: return 'Configure the relevant rule below. Only the fields for this promotion type are used by the server.';
  }
}

export default function FeaturedCollectionsManager() {
  const { outletId, isOwner } = useAdminOutlet();
  const [items, setItems] = useState<FeaturedCollection[]>([]);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [addons, setAddons] = useState<FeaturedCollectionAdminAddOn[]>([]);
  const [settings, setSettings] = useState<FeaturedCollectionSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<FeaturedCollection | null>(null);
  const [form, setForm] = useState<FeaturedCollectionInput>(emptyForm());
  const [search, setSearch] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewItems, setPreviewItems] = useState<Array<{ itemId: string; variant: string; quantity: number }>>([]);
  const [previewResult, setPreviewResult] = useState<{ subtotal: number; discount: number; payableSubtotal: number; label: string; rewardUnits: Array<{ itemId: string; variant?: string; quantity: number; unitPrice: number }>; freeItemId?: string; freeQuantity?: number; rewardVariant?: string } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [activeBuilderSection, setActiveBuilderSection] = useState<BuilderSectionId>('scope');
  const loadRequestRef = useRef(0);

  const load = async () => {
    if (!outletId) return;
    const requestId = ++loadRequestRef.current;
    try {
      setLoading(true);
      setError(null);
      const [collections, menuItems, currentSettings, outletAddons] = await Promise.all([
        getFeaturedCollections(outletId),
        getFeaturedCollectionMenu(outletId),
        getFeaturedCollectionSettings(),
        getFeaturedCollectionAddOns(outletId),
      ]);
      if (requestId !== loadRequestRef.current) return;
      setItems(Array.isArray(collections) ? collections : []);
      setMenu(Array.isArray(menuItems) ? menuItems.filter((item) => item.active) : []);
      setSettings(currentSettings);
      setAddons(Array.isArray(outletAddons) ? outletAddons.filter((item) => item.active) : []);
    } catch (loadError) {
      if (requestId !== loadRequestRef.current) return;
      setError(loadError instanceof Error ? loadError.message : 'Failed to load Featured Collections');
    } finally {
      if (requestId === loadRequestRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [outletId]);

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return menu;
    return menu.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q),
    );
  }, [menu, search]);

  const collectionMenu = useMemo(
    () => menu.filter((item) => form.productIds.includes(item._id)),
    [menu, form.productIds],
  );

  useEffect(() => {
    if (collectionMenu.length === 0) {
      setPreviewItems([]);
      return;
    }
    setPreviewItems((current) =>
      collectionMenu.map((item) => {
        const existing = current.find((entry) => entry.itemId === item._id);
        return existing ?? {
          itemId: item._id,
          variant: item.variants[0]?.name ?? '',
          quantity: 1,
        };
      }),
    );
  }, [collectionMenu]);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm(), outletId: outletId ?? undefined });
    setImageFile(null);
    setSearch('');
    setError(null);
    setNotice(null);
    setPreviewResult(null);
    setActiveBuilderSection('scope');
  };

  const openEdit = (item: FeaturedCollection) => {
    setEditing(item);
    setForm({
      id: item.id,
      name: item.name,
      description: item.description ?? '',
      displayOrder: item.displayOrder,
      showOnHome: item.showOnHome,
      active: item.active,
      productIds: item.productIds,
      promotion: item.promotion
        ? {
            name: item.promotion.name,
            type: item.promotion.type,
            enabled: item.promotion.enabled,
            startsAt: item.promotion.startsAt,
            endsAt: item.promotion.endsAt,
            config: item.promotion.config ?? {},
          }
        : emptyPromotion(),
    });
    setImageFile(null);
    setSearch('');
    setError(null);
    setNotice(null);
    setPreviewResult(null);
    setActiveBuilderSection('scope');
  };

  const selectedPromotion = form.promotion;
  const promotionType = selectedPromotion?.type ?? 'percentage';
  const config = (selectedPromotion?.config ?? {}) as CollectionPromotionConfig;

  const updatePromotion = (patch: Partial<NonNullable<typeof form.promotion>>) => {
    setForm((current) => ({
      ...current,
      promotion: {
        ...(current.promotion ?? emptyPromotion()),
        ...patch,
      },
    }));
  };

  const updatePromotionConfig = (patch: Partial<CollectionPromotionConfig>) => {
    setForm((current) => ({
      ...current,
      promotion: {
        ...(current.promotion ?? emptyPromotion()),
        config: {
          ...((current.promotion?.config ?? {}) as CollectionPromotionConfig),
          ...patch,
        },
      },
    }));
  };

  const toggleProduct = (id: string) => {
    setForm((current) => ({
      ...current,
      productIds: current.productIds.includes(id)
        ? current.productIds.filter((value) => value !== id)
        : [...current.productIds, id],
    }));
  };

  const selectedRewardItemId = String(config.rewardItemId ?? '');
  const selectedRewardItem = menu.find((item) => item._id === selectedRewardItemId);

  const setRewardItem = (itemId: string) => {
    updatePromotionConfig({
      rewardItemId: itemId || undefined,
      // Blank means “auto”: the backend chooses the cheapest active variant.
      // Do not silently force the first menu variant.
      rewardVariant: undefined,
    });
  };

  const eligibleItems = Array.isArray(config.eligibleItems) ? config.eligibleItems : [];
  const buyItems = Array.isArray(config.buyItems) ? config.buyItems : [];
  const getItems = Array.isArray(config.getItems) ? config.getItems : [];
  const bundleItems = Array.isArray(config.bundleItems) ? config.bundleItems : [];
  const tiers = Array.isArray(config.tiers) ? config.tiers : [];

  const showEligibleBuilder = ![
    'buy_x_get_y_free',
    'buy_x_get_y_discount',
    'fixed_combo_price',
  ].includes(promotionType);

  const showBuyGetBuilder = [
    'buy_x_get_y_free',
    'buy_x_get_y_discount',
  ].includes(promotionType);

  const showBundleBuilder = ['fixed_combo_price', 'mix_match_fixed_price', 'any_x_fixed_price'].includes(promotionType);
  const showAddonPicker = promotionType === 'free_addon' || promotionType === 'discounted_addon';
  const showThresholdBasis = [
    'spend_threshold_free_item',
    'spend_threshold_flat',
    'spend_threshold_percentage',
    'tiered_percentage',
    'tiered_flat',
  ].includes(promotionType);
  const showTiers = promotionType === 'tiered_percentage' || promotionType === 'tiered_flat';
  const showMaxApplications = [
    'bogo',
    'buy_x_get_y_free',
    'buy_x_get_y_discount',
    'second_item_percentage',
    'nth_item_free',
    'nth_item_percentage',
    'fixed_combo_price',
    'mix_match_fixed_price',
    'any_x_fixed_price',
  ].includes(promotionType);

  const schedule = config.schedule;
  const scheduleEnabled = Boolean(schedule);
  const rewardSelection = config.rewardSelection;
  const updateSchedule = (patch: Partial<NonNullable<CollectionPromotionConfig['schedule']>>) => {
    const current = schedule ?? defaultSchedule();
    updatePromotionConfig({ schedule: { ...current, ...patch } });
  };

  const previewPromotion = async () => {
    if (!outletId || !selectedPromotion || previewItems.length === 0) return;
    try {
      setPreviewing(true);
      setError(null);
      const result = await previewFeaturedCollectionPromotion(outletId, selectedPromotion, previewItems);
      setPreviewResult(result);
    } catch (previewError) {
      setError(previewError instanceof Error ? previewError.message : 'Failed to calculate promotion preview');
    } finally {
      setPreviewing(false);
    }
  };

  const promotionTypeLabel = PROMOTION_TYPES.find((option) => option.value === promotionType)?.label ?? promotionType;
  const audienceLabel = {
    everyone: 'Everyone',
    new_users: 'New users',
    existing_users: 'Existing users',
    returning_users: 'Returning users',
  }[config.eligibility?.audience ?? 'everyone'] ?? 'Everyone';
  const scheduleDaysLabel = (schedule?.daysOfWeek ?? []).map((value) => SCHEDULE_DAYS.find((day) => day.value === value)?.label).filter(Boolean).join(', ') || 'No days';
  const scopeSummary = `${form.name.trim() || 'Untitled collection'} · ${form.productIds.length} products`;
  const productsSummary = `${form.productIds.length} collection products · exact variants configured in rules`;
  const offerTypeSummary = `${selectedPromotion?.name?.trim() || 'Untitled promotion'} · ${promotionTypeLabel}`;
  const offerRulesSummary = `${eligibleItems.length} eligible · ${buyItems.length} buy · ${getItems.length} get · ${bundleItems.length} bundle`;
  const rewardSummary = showTiers ? `${tiers.length} tier${tiers.length === 1 ? '' : 's'}` : showAddonPicker ? `${(config.addonIds ?? []).length} add-on${(config.addonIds ?? []).length === 1 ? '' : 's'}` : config.rewardItemId ? 'Reward item configured' : ['nth_item_free', 'nth_item_percentage'].includes(promotionType) ? `Nth reward: ${rewardSelection?.mode ?? 'cheapest'}` : 'Configured as applicable';
  const eligibilitySummary = `${audienceLabel} · ${config.eligibility?.minimumOrderCount ?? 0}–${config.eligibility?.maximumOrderCount ?? '∞'} previous orders`;
  const scheduleSummary = `${selectedPromotion?.startsAt || selectedPromotion?.endsAt ? `${selectedPromotion?.startsAt ? new Date(selectedPromotion.startsAt).toLocaleDateString() : 'Now'} → ${selectedPromotion?.endsAt ? new Date(selectedPromotion.endsAt).toLocaleDateString() : 'Open'}` : 'No date range'} · ${scheduleEnabled ? `${scheduleDaysLabel} · ${(schedule?.timeWindows ?? []).length} window${(schedule?.timeWindows ?? []).length === 1 ? '' : 's'}` : 'No weekly schedule'}`;
  const usageSummary = `Per customer: ${config.limits?.perCustomer ?? '∞'} · Daily: ${config.limits?.daily ?? '∞'} · Total: ${config.limits?.campaign ?? '∞'}`;
  const stackingSummary = `${config.stacking?.blockCustomerCoupons !== false ? 'Coupons blocked' : 'Coupons allowed'} · ${config.stacking?.allowOutletOffers === true ? 'Outlet offers allowed' : 'Outlet offers blocked'}`;
  const prioritySummary = `Priority ${config.priority ?? 100} · lower number wins`;
  const previewSummary = previewResult ? `₹${previewResult.payableSubtotal.toFixed(2)} final · -₹${previewResult.discount.toFixed(2)} discount` : `${previewItems.length} test item${previewItems.length === 1 ? '' : 's'} · preview not calculated`;
  const saveSummary = editing ? `Update “${editing.name}”` : 'Create new Featured Collection';


  const sectionForError = (message: string): BuilderSectionId => {
    const normalized = message.toLowerCase();
    if (normalized.includes('collection id') || normalized.includes('collection name') || normalized.includes('active collections')) return 'scope';
    if (normalized.includes('menu product')) return 'products';
    if (normalized.includes('promotion')) return 'offerType';
    if (normalized.includes('fixed combo') || normalized.includes('buy/get')) return 'offerRules';
    return activeBuilderSection;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!outletId) return;

    try {
      setSaving(true);
      setError(null);
      setNotice(null);

      if (!form.id.trim()) throw new Error('Collection ID is required');
      if (!form.name.trim()) throw new Error('Collection name is required');
      if (form.productIds.length === 0) throw new Error('Select at least one menu product');
      if (form.active && !form.promotion?.name?.trim()) {
        throw new Error('Active collections require a collection promotion');
      }
      if (promotionType === 'fixed_combo_price') {
        const requiredSlots = Math.max(1, Number(config.bundleQuantity ?? 0));
        const legacyUntargetedFixedCombo = Boolean(
          editing?.promotion?.type === 'fixed_combo_price' &&
          !editing.promotion.config?.bundleItems?.length,
        );
        if (!legacyUntargetedFixedCombo && (!requiredSlots || bundleItems.length !== requiredSlots)) {
          throw new Error(`Fixed combo requires exactly ${requiredSlots || 'the configured number of'} bundle slots.`);
        }
      }
      if ((promotionType === 'buy_x_get_y_free' || promotionType === 'buy_x_get_y_discount') &&
          buyItems.length === 0 && getItems.length === 0 && eligibleItems.length === 0) {
        throw new Error('Select at least one Buy/Get product or eligible collection variant.');
      }

      const cleanedConfig: CollectionPromotionConfig = {
        ...config,
        eligibleItems: eligibleItems.length ? eligibleItems : undefined,
        buyItems: buyItems.length ? buyItems : undefined,
        getItems: getItems.length ? getItems : undefined,
        bundleItems: bundleItems.length ? bundleItems : undefined,
        tiers: showTiers && tiers.length ? tiers : undefined,
        addonIds: showAddonPicker && Array.isArray(config.addonIds) && config.addonIds.length
          ? config.addonIds
          : undefined,
      };

      const payload: FeaturedCollectionInput = {
        ...form,
        outletId,
        id: form.id.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
        name: form.name.trim(),
        description: form.description?.trim() || undefined,
        promotion: form.promotion?.name?.trim()
          ? {
              ...form.promotion,
              name: form.promotion.name.trim(),
              config: cleanedConfig,
            }
          : undefined,
      };

      let saved: FeaturedCollection;
      if (editing) {
        saved = await updateFeaturedCollection(editing.id, payload);
      } else {
        saved = await createFeaturedCollection(payload);
      }

      if (imageFile) {
        await uploadFeaturedCollectionImage(saved.id, imageFile);
      }

      setNotice(editing ? 'Featured Collection updated.' : 'Featured Collection created.');
      setEditing(null);
      setForm(emptyForm());
      setImageFile(null);
      await load();
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Failed to save Featured Collection';
      setError(message);
      setActiveBuilderSection(sectionForError(message));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: FeaturedCollection) => {
    if (!window.confirm(`Delete "${item.name}"?`)) return;
    try {
      setError(null);
      setNotice(null);
      await deleteFeaturedCollection(item.id);
      setNotice('Featured Collection deleted.');
      if (editing?.id === item.id) {
        setEditing(null);
        setForm(emptyForm());
      }
      await load();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Failed to delete Featured Collection');
    }
  };

  const updateSettings = async (patch: Partial<FeaturedCollectionSettings>) => {
    try {
      setError(null);
      const updated = await updateFeaturedCollectionSettings(patch);
      setSettings(updated);
      setNotice('Featured Collection display settings updated.');
    } catch (settingsError) {
      setError(settingsError instanceof Error ? settingsError.message : 'Failed to update collection settings');
    }
  };

  if (!isOwner) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
        Featured Collection management is available to the owner account.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {(error || notice) ? (
        <div className={`rounded-2xl border px-4 py-3 text-sm ${error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
          {error ?? notice}
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-pink-600">CURATED HOME CONTENT</p>
              <h2 className="mt-1 text-xl font-bold text-zinc-950">Featured Collections</h2>
              <p className="mt-1 text-sm text-zinc-500">Product collections with an isolated server-authoritative promotion. Variant targeting is configured inside the promotion builder.</p>
            </div>
            <button type="button" onClick={openCreate} className="rounded-xl bg-zinc-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800">New collection</button>
          </div>

          {loading ? (
            <div className="rounded-xl bg-zinc-50 px-4 py-8 text-center text-sm text-zinc-500">Loading…</div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-300 px-4 py-10 text-center text-sm text-zinc-500">No Featured Collections configured for this outlet.</div>
          ) : (
            <div className="space-y-3">
              {[...items]
                .sort((a, b) => a.displayOrder - b.displayOrder)
                .map((item) => (
                  <div key={item.id} className="rounded-2xl border border-zinc-200 p-4">
                    <div className="flex gap-4">
                      <div className="h-20 w-28 shrink-0 overflow-hidden rounded-xl bg-zinc-100">
                        {item.imageUrl ? <img src={item.imageUrl} alt="" className="h-full w-full object-cover" /> : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-bold text-zinc-950">{item.name}</h3>
                          <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${item.active ? 'bg-emerald-100 text-emerald-700' : 'bg-zinc-100 text-zinc-500'}`}>{item.active ? 'ACTIVE' : 'OFF'}</span>
                          <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${item.showOnHome ? 'bg-pink-100 text-pink-700' : 'bg-zinc-100 text-zinc-500'}`}>{item.showOnHome ? 'HOME' : 'HIDDEN'}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                          <span>{item.productIds.length} products · order {item.displayOrder} · {item.promotion?.type ?? 'no promotion'}</span>
                          {item.promotion ? <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${promotionStatus(item.promotion) === 'ACTIVE' ? 'bg-emerald-100 text-emerald-700' : promotionStatus(item.promotion) === 'SCHEDULED' ? 'bg-blue-100 text-blue-700' : promotionStatus(item.promotion) === 'PAUSED' ? 'bg-amber-100 text-amber-800' : 'bg-zinc-100 text-zinc-500'}`}>{promotionStatus(item.promotion)}</span> : null}
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button type="button" onClick={() => openEdit(item)} className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-zinc-800">Edit</button>
                          <button type="button" onClick={() => void updateFeaturedCollection(item.id, { active: !item.active }).then(load).catch((e) => setError(e instanceof Error ? e.message : 'Failed to update collection'))} className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-zinc-800">{item.active ? 'Disable' : 'Enable'}</button>
                          <button type="button" onClick={() => void updateFeaturedCollection(item.id, { showOnHome: !item.showOnHome }).then(load).catch((e) => setError(e instanceof Error ? e.message : 'Failed to update collection'))} className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-zinc-800">{item.showOnHome ? 'Hide on home' : 'Show on home'}</button>
                          <button type="button" onClick={() => void remove(item)} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700">Delete</button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-pink-600">HOME DISPLAY</p>
          <h2 className="mt-1 text-lg font-bold text-zinc-950">Collection rail settings</h2>
          <div className="mt-4 space-y-4">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-600">Title</span>
              <input className={inputClass} value={settings?.title ?? ''} onChange={(event) => setSettings((current) => current ? { ...current, title: event.target.value } : current)} onBlur={() => settings && void updateSettings({ title: settings.title })} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-600">Subtitle</span>
              <input className={inputClass} value={settings?.subtitle ?? ''} onChange={(event) => setSettings((current) => current ? { ...current, subtitle: event.target.value } : current)} onBlur={() => settings && void updateSettings({ subtitle: settings.subtitle })} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-600">Home card limit</span>
              <input className={inputClass} type="number" min="1" max="20" value={settings?.homeLimit ?? 4} onChange={(event) => setSettings((current) => current ? { ...current, homeLimit: Number(event.target.value) } : current)} onBlur={() => settings && void updateSettings({ homeLimit: settings.homeLimit })} />
            </label>
            <label className="flex items-center gap-2 text-sm font-semibold text-zinc-700">
              <input type="checkbox" checked={settings?.enabled !== false} onChange={(event) => void updateSettings({ enabled: event.target.checked })} />
              Featured Collections enabled
            </label>
          </div>
        </section>
      </div>

      <form onSubmit={submit} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-pink-600">PROMOTION BUILDER</p>
            <h2 className="mt-1 text-xl font-bold text-zinc-950">{editing ? `Edit ${editing.name}` : 'Build a Featured Collection'}</h2>
            <p className="mt-1 max-w-3xl text-sm text-zinc-500">Configure the campaign in twelve focused sections. Only the section you open expands, while every existing backend field and calculation remains unchanged.</p>
          </div>
          <button type="button" onClick={openCreate} className="rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-semibold text-zinc-800">Reset form</button>
        </div>

        <div className="mt-5 rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs text-zinc-600">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span><strong className="text-zinc-900">12 sections</strong> · one open at a time</span>
            <span>{selectedPromotion?.enabled !== false ? 'Promotion enabled' : 'Promotion paused'}</span>
            <span>Status: <strong className="text-zinc-900">{selectedPromotion ? promotionStatus(selectedPromotion as FeaturedCollection['promotion']) : 'NO PROMOTION'}</strong></span>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          <BuilderSection
            id="scope"
            number={1}
            title="Scope"
            summary={scopeSummary}
            description="Define the collection itself. These fields control collection identity and home visibility, not promotion calculation."
            activeSection={activeBuilderSection}
            onToggle={setActiveBuilderSection}
          >
            <div className="grid gap-4 lg:grid-cols-4">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-zinc-600">Collection ID</span>
                <input className={inputClass} value={form.id} disabled={Boolean(editing)} onChange={(e) => setForm({ ...form, id: e.target.value })} placeholder="newly-launched" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-zinc-600">Name</span>
                <input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Newly Launched" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-zinc-600">Display order</span>
                <input className={inputClass} type="number" value={form.displayOrder ?? 0} onChange={(e) => setForm({ ...form, displayOrder: Number(e.target.value) })} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-zinc-600">Card image</span>
                <input className="w-full text-sm" type="file" accept="image/webp,image/png,image/jpeg" onChange={(e) => setImageFile(e.target.files?.[0] ?? null)} />
              </label>
            </div>

            <label className="mt-4 block">
              <span className="mb-1 block text-xs font-semibold text-zinc-600">Description</span>
              <textarea className={inputClass} rows={2} value={form.description ?? ''} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </label>

            <div className="mt-4 flex flex-wrap gap-5 text-sm font-semibold text-zinc-700">
              <label className="flex items-center gap-2"><input type="checkbox" checked={form.active !== false} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={form.showOnHome !== false} onChange={(e) => setForm({ ...form, showOnHome: e.target.checked })} /> Show on home</label>
            </div>
          </BuilderSection>

          <BuilderSection
            id="products"
            number={2}
            title="Products & Variants"
            summary={productsSummary}
            description="Choose the products that belong to the collection. Variant targeting is configured in Offer Rules; the backend allows the same product in multiple active collections only when their promotion variant scopes do not overlap."
            activeSection={activeBuilderSection}
            onToggle={setActiveBuilderSection}
          >
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-bold text-zinc-950">Collection products</h3>
                <p className="text-xs text-zinc-500">These products are the collection membership. Exact variant overlap is checked from the promotion rules before an active collection is saved.</p>
              </div>
              <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-600">{form.productIds.length} selected</span>
            </div>
            <input className={`${inputClass} mt-3`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search menu products…" />
            <div className="mt-3 max-h-[380px] overflow-auto rounded-xl border border-zinc-200 divide-y divide-zinc-100">
              {filteredMenu.map((item) => (
                <label key={item._id} className="flex cursor-pointer items-center gap-3 px-3 py-3 hover:bg-zinc-50">
                  <input type="checkbox" checked={form.productIds.includes(item._id)} onChange={() => toggleProduct(item._id)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-zinc-900">{item.name}</p>
                    <p className="text-xs text-zinc-500">{item.category} · {item.variants.length} variants</p>
                  </div>
                </label>
              ))}
              {filteredMenu.length === 0 ? <div className="px-4 py-8 text-center text-sm text-zinc-500">No menu products match the search.</div> : null}
            </div>
          </BuilderSection>

          <BuilderSection
            id="offerType"
            number={3}
            title="Offer Type"
            summary={offerTypeSummary}
            description="Name and enable the promotion, then select exactly one promotion type. Changing the type resets only its type-specific config, matching the existing behavior."
            activeSection={activeBuilderSection}
            onToggle={setActiveBuilderSection}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Promotion name</span>
                <input className={inputClass} value={selectedPromotion?.name ?? ''} onChange={(e) => updatePromotion({ name: e.target.value })} placeholder="20% OFF Selected Pizzas" />
              </label>
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Offer type</span>
                <select
                  className={inputClass}
                  value={promotionType}
                  onChange={(e) => {
                    const type = e.target.value as CollectionPromotionType;
                    updatePromotion({ type, config: defaultPromotionConfig(type) });
                  }}
                >
                  {PROMOTION_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm font-semibold text-zinc-700 sm:col-span-2">
                <input type="checkbox" checked={selectedPromotion?.enabled !== false} onChange={(e) => updatePromotion({ enabled: e.target.checked })} /> Promotion enabled
              </label>
            </div>
            <div className="mt-4 rounded-xl border border-pink-100 bg-pink-50 p-3 text-xs text-pink-900">
              {promotionHelp(promotionType)}
            </div>
          </BuilderSection>

          <BuilderSection
            id="offerRules"
            number={4}
            title="Offer Rules"
            summary={offerRulesSummary}
            description="Set quantities, thresholds, caps, and exact qualifying products or variants. Fields not used by the selected offer type are hidden."
            activeSection={activeBuilderSection}
            onToggle={setActiveBuilderSection}
          >
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {['percentage', 'flat', 'second_item_percentage', 'nth_item_percentage', 'quantity_percentage', 'quantity_flat', 'spend_threshold_flat', 'spend_threshold_percentage', 'discounted_addon'].includes(promotionType) ? (
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-zinc-600">{promotionType === 'flat' || promotionType === 'quantity_flat' || promotionType === 'spend_threshold_flat' ? 'Discount amount' : 'Discount %'}</span>
                    <input className={inputClass} type="number" min="0" value={String(config.discountValue ?? '')} onChange={(e) => updatePromotionConfig({ discountValue: e.target.value === '' ? undefined : Number(e.target.value) })} />
                  </label>
                ) : null}

                {['quantity_percentage', 'quantity_flat'].includes(promotionType) ? (
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Minimum quantity</span>
                    <input className={inputClass} type="number" min="1" value={String(config.minQuantity ?? '')} onChange={(e) => updatePromotionConfig({ minQuantity: e.target.value === '' ? undefined : Number(e.target.value) })} />
                  </label>
                ) : null}

                {['buy_x_get_y_free', 'buy_x_get_y_discount'].includes(promotionType) ? (
                  <>
                    <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Buy quantity</span><input className={inputClass} type="number" min="1" value={String(config.buyQuantity ?? '')} onChange={(e) => updatePromotionConfig({ buyQuantity: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
                    <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Get quantity</span><input className={inputClass} type="number" min="1" value={String(config.getQuantity ?? '')} onChange={(e) => updatePromotionConfig({ getQuantity: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
                    {promotionType === 'buy_x_get_y_discount' ? <label className="block sm:col-span-2"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Get discount %</span><input className={inputClass} type="number" min="0" max="100" value={String(config.getDiscountPercentage ?? '')} onChange={(e) => updatePromotionConfig({ getDiscountPercentage: e.target.value === '' ? undefined : Number(e.target.value) })} /></label> : null}
                  </>
                ) : null}

                {['nth_item_free', 'nth_item_percentage'].includes(promotionType) ? (
                  <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Every Nth item</span><input className={inputClass} type="number" min="2" value={String(config.nth ?? '')} onChange={(e) => updatePromotionConfig({ nth: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
                ) : null}

                {['fixed_combo_price', 'mix_match_fixed_price', 'any_x_fixed_price'].includes(promotionType) ? (
                  <>
                    <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Bundle quantity</span><input className={inputClass} type="number" min="1" value={String(config.bundleQuantity ?? '')} onChange={(e) => updatePromotionConfig({ bundleQuantity: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
                    <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Fixed price</span><input className={inputClass} type="number" min="0" value={String(config.fixedPrice ?? '')} onChange={(e) => updatePromotionConfig({ fixedPrice: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
                  </>
                ) : null}

                {['spend_threshold_free_item', 'spend_threshold_flat', 'spend_threshold_percentage'].includes(promotionType) ? (
                  <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Threshold amount</span><input className={inputClass} type="number" min="0" value={String(config.thresholdAmount ?? '')} onChange={(e) => updatePromotionConfig({ thresholdAmount: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
                ) : null}

                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Max discount amount (optional)</span>
                  <input className={inputClass} type="number" min="0" value={String(config.maxDiscountAmount ?? '')} onChange={(e) => updatePromotionConfig({ maxDiscountAmount: e.target.value === '' ? undefined : Number(e.target.value) })} placeholder="No cap" />
                </label>
              </div>

              {showThresholdBasis ? (
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Threshold / tier basis</span>
                  <select className={inputClass} value={config.thresholdBasis ?? 'collection'} onChange={(e) => updatePromotionConfig({ thresholdBasis: e.target.value as CollectionPromotionConfig['thresholdBasis'] })}>
                    <option value="collection">Entire collection subtotal</option>
                    <option value="eligible">Eligible product/variant subtotal</option>
                  </select>
                </label>
              ) : null}

              {showEligibleBuilder ? (
                <SelectorBuilder
                  label="Eligible products & variants"
                  helper="Leave variants on All variants to include every variant. Turn it off and choose exact variants for granular control."
                  menu={collectionMenu}
                  value={eligibleItems}
                  onChange={(next) => updatePromotionConfig({ eligibleItems: next })}
                />
              ) : null}

              {showBuyGetBuilder ? (
                <div className="grid gap-3">
                  <SelectorBuilder label="BUY — qualifying products/variants" helper="Only these items count toward Buy quantity." menu={collectionMenu} value={buyItems} onChange={(next) => updatePromotionConfig({ buyItems: next })} />
                  <SelectorBuilder label="GET — rewarded products/variants" helper="These units receive the free/discounted reward. If empty, the eligible collection scope is used." menu={collectionMenu} value={getItems} onChange={(next) => updatePromotionConfig({ getItems: next })} />
                </div>
              ) : null}

              {showBundleBuilder ? (
                <SelectorBuilder
                  label={promotionType === 'fixed_combo_price' ? 'Exact combo slots' : 'Bundle eligibility'}
                  helper={promotionType === 'fixed_combo_price'
                    ? 'Exactly one selector per slot. A slot may target all or specific variants, including the same product in multiple slots.'
                    : 'Choose the products/variants that may fill the bundle. The engine selects the highest-value eligible units without reusing a cart unit.'}
                  menu={collectionMenu}
                  value={bundleItems}
                  onChange={(next) => updatePromotionConfig({ bundleItems: next })}
                  slotCount={promotionType === 'fixed_combo_price' ? Math.max(1, Number(config.bundleQuantity ?? 1)) : undefined}
                  allowDuplicateItems={promotionType === 'fixed_combo_price'}
                />
              ) : null}

              <details className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3">
                <summary className="cursor-pointer text-sm font-semibold text-zinc-900">Advanced config JSON</summary>
                <p className="mt-2 text-[11px] text-zinc-500">Optional escape hatch for future rule properties. The server still validates the final config.</p>
                <textarea className={`${inputClass} mt-3 font-mono text-xs`} rows={10} value={JSON.stringify(config, null, 2)} onChange={(e) => { try { const parsed = JSON.parse(e.target.value || '{}') as CollectionPromotionConfig; updatePromotion({ config: parsed }); setError(null); } catch { setError('Advanced config JSON is invalid.'); setActiveBuilderSection('offerRules'); } }} />
              </details>
            </div>
          </BuilderSection>

          <BuilderSection
            id="reward"
            number={5}
            title="Reward"
            summary={rewardSummary}
            description="Configure the actual reward behavior for nth-item, spend-threshold, add-on, and tiered promotions."
            activeSection={activeBuilderSection}
            onToggle={setActiveBuilderSection}
          >
            {['nth_item_free', 'nth_item_percentage'].includes(promotionType) ? (
              <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3">
                <p className="text-sm font-bold text-zinc-950">Nth-item reward selection</p>
                <p className="mt-1 text-[11px] text-zinc-500">Choose which eligible unit receives the reward. Cheapest is the legacy-safe default.</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <select
                    className={inputClass}
                    value={rewardSelection?.mode ?? 'cheapest'}
                    onChange={(e) => updatePromotionConfig({ rewardSelection: { ...(rewardSelection ?? { mode: 'cheapest' }), mode: e.target.value as NonNullable<CollectionPromotionConfig['rewardSelection']>['mode'] } })}
                  >
                    <option value="cheapest">Cheapest eligible item</option>
                    <option value="most_expensive">Most expensive eligible item</option>
                    <option value="same_product">Same product</option>
                    <option value="specific_product">Specific product</option>
                    <option value="specific_variant">Specific variant</option>
                  </select>
                  {(rewardSelection?.mode === 'specific_product' || rewardSelection?.mode === 'specific_variant') ? (
                    <select
                      className={inputClass}
                      value={rewardSelection?.itemId ?? ''}
                      onChange={(e) => updatePromotionConfig({ rewardSelection: { ...(rewardSelection ?? { mode: 'specific_product' }), itemId: e.target.value || undefined, variants: [] } })}
                    >
                      <option value="">Select reward product</option>
                      {collectionMenu.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
                    </select>
                  ) : null}
                </div>
                {rewardSelection?.mode === 'specific_variant' && rewardSelection.itemId ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(collectionMenu.find((item) => item._id === rewardSelection.itemId)?.variants ?? []).map((variant) => {
                      const selected = rewardSelection?.variants?.some((name) => name.toLowerCase() === variant.name.toLowerCase()) ?? false;
                      return (
                        <label key={variant.name} className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-[10px] font-semibold text-zinc-700">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => updatePromotionConfig({ rewardSelection: { ...(rewardSelection ?? { mode: 'specific_variant' }), variants: selected ? (rewardSelection?.variants ?? []).filter((name) => name !== variant.name) : [...(rewardSelection?.variants ?? []), variant.name] } })}
                          />
                          {variant.name} · ₹{variant.price}
                        </label>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            {promotionType === 'spend_threshold_free_item' ? (
              <div className="grid gap-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-3 sm:grid-cols-2">
                <label className="block sm:col-span-2"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Free reward item</span><select className={inputClass} value={selectedRewardItemId} onChange={(e) => setRewardItem(e.target.value)}><option value="">Select reward item</option>{menu.map((item) => <option key={item._id} value={item._id}>{item.name} · {item.category}</option>)}</select></label>
                <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Reward quantity</span><input className={inputClass} type="number" min="1" value={String(config.rewardQuantity ?? '')} onChange={(e) => updatePromotionConfig({ rewardQuantity: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
                <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Reward variant</span><select className={inputClass} value={String(config.rewardVariant ?? '')} disabled={!selectedRewardItem} onChange={(e) => updatePromotionConfig({ rewardVariant: e.target.value || undefined })}><option value="">Auto · cheapest active variant</option>{selectedRewardItem?.variants.map((variant) => <option key={variant.name} value={variant.name}>{variant.name} · ₹{variant.price}</option>)}</select></label>
              </div>
            ) : null}

            {showAddonPicker ? (
              <div className="mt-4 rounded-2xl border border-zinc-200 bg-zinc-50 p-3">
                <p className="text-sm font-bold text-zinc-950">Eligible add-ons</p>
                <p className="mt-1 text-[11px] text-zinc-500">Select exact add-ons from this outlet. The server resolves them by ID at checkout.</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {addons.map((addon) => {
                    const checked = Array.isArray(config.addonIds) && config.addonIds.includes(addon._id);
                    return <label key={addon._id} className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700"><input type="checkbox" checked={checked} onChange={() => updatePromotionConfig({ addonIds: checked ? (config.addonIds ?? []).filter((id) => id !== addon._id) : [...(config.addonIds ?? []), addon._id] })} />{addon.name}</label>;
                  })}
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {promotionType === 'discounted_addon' ? <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Add-on discount %</span><input className={inputClass} type="number" min="0" max="100" value={String(config.addonDiscountPercentage ?? '')} onChange={(e) => updatePromotionConfig({ addonDiscountPercentage: e.target.value === '' ? undefined : Number(e.target.value) })} /></label> : <span />}
                  <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Max rewarded add-on quantity</span><input className={inputClass} type="number" min="1" value={String(config.addonMaxQuantity ?? '')} onChange={(e) => updatePromotionConfig({ addonMaxQuantity: e.target.value === '' ? undefined : Number(e.target.value) })} placeholder="Unlimited" /></label>
                </div>
                <div className="mt-3">
                  <SelectorBuilder
                    label="Attach reward to (optional)"
                    helper="Leave empty to apply to an eligible add-on on any qualifying product. Select a product/variant for a granular target."
                    menu={collectionMenu}
                    value={config.addonTarget ? [config.addonTarget] : []}
                    onChange={(next) => updatePromotionConfig({ addonTarget: next[0] })}
                  />
                </div>
              </div>
            ) : null}

            {showTiers ? (
              <div className="mt-4">
                <TierBuilder menu={menu} tiers={tiers} onChange={(next) => updatePromotionConfig({ tiers: next })} />
              </div>
            ) : null}

            {!['nth_item_free', 'nth_item_percentage', 'spend_threshold_free_item', 'free_addon', 'discounted_addon', 'tiered_percentage', 'tiered_flat'].includes(promotionType) ? (
              <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50 px-4 py-5 text-center text-xs text-zinc-500">This promotion type does not need a separate reward selector. Its reward is defined directly by the Offer Rules fields.</div>
            ) : null}
          </BuilderSection>

          <BuilderSection
            id="eligibility"
            number={6}
            title="Customer Eligibility"
            summary={eligibilitySummary}
            description="Limit the promotion by customer audience and prior order count without changing the existing backend eligibility checks."
            activeSection={activeBuilderSection}
            onToggle={setActiveBuilderSection}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Customer audience</span><select className={inputClass} value={config.eligibility?.audience ?? 'everyone'} onChange={(e) => updatePromotionConfig({ eligibility: { ...(config.eligibility ?? {}), audience: e.target.value as NonNullable<CollectionPromotionConfig['eligibility']>['audience'] } })}><option value="everyone">Everyone</option><option value="new_users">New users only</option><option value="existing_users">Existing users only</option><option value="returning_users">Returning users (2+ previous orders)</option></select></label>
              <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Minimum previous orders</span><input className={inputClass} type="number" min="0" value={String(config.eligibility?.minimumOrderCount ?? '')} onChange={(e) => updatePromotionConfig({ eligibility: { ...(config.eligibility ?? {}), minimumOrderCount: e.target.value === '' ? undefined : Number(e.target.value) } })} /></label>
              <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Maximum previous orders</span><input className={inputClass} type="number" min="0" value={String(config.eligibility?.maximumOrderCount ?? '')} onChange={(e) => updatePromotionConfig({ eligibility: { ...(config.eligibility ?? {}), maximumOrderCount: e.target.value === '' ? undefined : Number(e.target.value) } })} /></label>
            </div>
          </BuilderSection>

          <BuilderSection
            id="schedule"
            number={7}
            title="Schedule"
            summary={scheduleSummary}
            description="Control the overall start/end date and, optionally, recurring weekly windows."
            activeSection={activeBuilderSection}
            onToggle={setActiveBuilderSection}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Starts at (optional)</span>
                <input className={inputClass} type="datetime-local" value={selectedPromotion?.startsAt ? new Date(selectedPromotion.startsAt).toISOString().slice(0, 16) : ''} onChange={(e) => updatePromotion({ startsAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Ends at (optional)</span>
                <input className={inputClass} type="datetime-local" value={selectedPromotion?.endsAt ? new Date(selectedPromotion.endsAt).toISOString().slice(0, 16) : ''} onChange={(e) => updatePromotion({ endsAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })} />
              </label>
            </div>

            <div className="mt-4 rounded-2xl border border-zinc-200 bg-zinc-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-zinc-950">Recurring schedule</p>
                  <p className="mt-1 text-[11px] text-zinc-500">The campaign must be inside the date range and an allowed weekday/time window to be live.</p>
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
                  <input type="checkbox" checked={scheduleEnabled} onChange={(e) => updatePromotionConfig({ schedule: e.target.checked ? (schedule ?? defaultSchedule()) : undefined })} />
                  Use weekly schedule
                </label>
              </div>
              {scheduleEnabled ? (
                <div className="mt-3 space-y-3">
                  <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Timezone</span><input className={inputClass} value={schedule?.timezone ?? 'Asia/Kolkata'} onChange={(e) => updateSchedule({ timezone: e.target.value })} /></label>
                  <div>
                    <span className="mb-2 block text-[11px] font-semibold text-zinc-600">Allowed days</span>
                    <div className="flex flex-wrap gap-2">
                      {SCHEDULE_DAYS.map((day) => {
                        const checked = schedule?.daysOfWeek?.includes(day.value) ?? false;
                        return <label key={day.value} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-[10px] font-semibold ${checked ? 'border-pink-300 bg-pink-50 text-pink-700' : 'border-zinc-200 bg-white text-zinc-600'}`}><input type="checkbox" checked={checked} onChange={() => updateSchedule({ daysOfWeek: checked ? (schedule?.daysOfWeek ?? []).filter((value) => value !== day.value) : [...(schedule?.daysOfWeek ?? []), day.value] })} />{day.label}</label>;
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-3"><span className="text-[11px] font-semibold text-zinc-600">Daily time windows</span><button type="button" onClick={() => updateSchedule({ timeWindows: [...(schedule?.timeWindows ?? []), { start: '18:00', end: '22:00' }] })} className="rounded-lg bg-zinc-950 px-2.5 py-1.5 text-[10px] font-semibold text-white">Add window</button></div>
                    <div className="mt-2 space-y-2">
                      {(schedule?.timeWindows ?? []).map((window, index) => (
                        <div key={`${index}-${window.start}-${window.end}`} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                          <input className={inputClass} type="time" value={window.start} onChange={(e) => updateSchedule({ timeWindows: (schedule?.timeWindows ?? []).map((entry, entryIndex) => entryIndex === index ? { ...entry, start: e.target.value } : entry) })} />
                          <input className={inputClass} type="time" value={window.end} onChange={(e) => updateSchedule({ timeWindows: (schedule?.timeWindows ?? []).map((entry, entryIndex) => entryIndex === index ? { ...entry, end: e.target.value } : entry) })} />
                          <button type="button" disabled={(schedule?.timeWindows?.length ?? 0) <= 1} onClick={() => updateSchedule({ timeWindows: (schedule?.timeWindows ?? []).filter((_, entryIndex) => entryIndex !== index) })} className="rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-40">Remove</button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </BuilderSection>

          <BuilderSection
            id="usage"
            number={8}
            title="Usage Limits"
            summary={usageSummary}
            description="Control per-order application count plus campaign-level customer, daily, and total usage limits."
            activeSection={activeBuilderSection}
            onToggle={setActiveBuilderSection}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {showMaxApplications ? (
                <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Max applications per order (optional)</span><input className={inputClass} type="number" min="1" value={String(config.maxApplicationsPerOrder ?? '')} onChange={(e) => updatePromotionConfig({ maxApplicationsPerOrder: e.target.value === '' ? undefined : Number(e.target.value) })} placeholder="Unlimited" /></label>
              ) : null}
              <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Per customer limit</span><input className={inputClass} type="number" min="1" value={String(config.limits?.perCustomer ?? '')} onChange={(e) => updatePromotionConfig({ limits: { ...(config.limits ?? {}), perCustomer: e.target.value === '' ? undefined : Number(e.target.value) } })} placeholder="Unlimited" /></label>
              <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Daily campaign limit</span><input className={inputClass} type="number" min="1" value={String(config.limits?.daily ?? '')} onChange={(e) => updatePromotionConfig({ limits: { ...(config.limits ?? {}), daily: e.target.value === '' ? undefined : Number(e.target.value) } })} placeholder="Unlimited" /></label>
              <label className="block"><span className="mb-1 block text-[11px] font-semibold text-zinc-600">Total campaign limit</span><input className={inputClass} type="number" min="1" value={String(config.limits?.campaign ?? '')} onChange={(e) => updatePromotionConfig({ limits: { ...(config.limits ?? {}), campaign: e.target.value === '' ? undefined : Number(e.target.value) } })} placeholder="Unlimited" /></label>
            </div>
          </BuilderSection>

          <BuilderSection
            id="stacking"
            number={9}
            title="Stacking"
            summary={stackingSummary}
            description="Decide how this Featured Collection promotion interacts with customer coupons, other Featured Collections, and outlet offers."
            activeSection={activeBuilderSection}
            onToggle={setActiveBuilderSection}
          >
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700"><input type="checkbox" checked={config.stacking?.blockCustomerCoupons !== false} onChange={(e) => updatePromotionConfig({ stacking: { ...(config.stacking ?? {}), blockCustomerCoupons: e.target.checked } })} />Block customer coupons</label>
              <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700"><input type="checkbox" checked={config.stacking?.allowFeaturedCollectionStacking !== false} onChange={(e) => updatePromotionConfig({ stacking: { ...(config.stacking ?? {}), allowFeaturedCollectionStacking: e.target.checked } })} />Allow another Featured Collection promotion to stack</label>
              <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700"><input type="checkbox" checked={config.stacking?.allowOutletOffers === true} onChange={(e) => updatePromotionConfig({ stacking: { ...(config.stacking ?? {}), allowOutletOffers: e.target.checked } })} />Allow outlet offer to stack</label>
            </div>
            <p className="mt-3 text-[10px] text-zinc-500">Outlet offers are only added when this switch is enabled; otherwise the legacy single-outlet-offer behavior remains unchanged.</p>
          </BuilderSection>

          <BuilderSection
            id="priority"
            number={10}
            title="Priority"
            summary={prioritySummary}
            description="Set the promotion priority used by the existing stacking resolution."
            activeSection={activeBuilderSection}
            onToggle={setActiveBuilderSection}
          >
            <label className="block max-w-sm">
              <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Promotion priority (lower wins)</span>
              <input className={inputClass} type="number" min="0" value={String(config.priority ?? 100)} onChange={(e) => updatePromotionConfig({ priority: e.target.value === '' ? 100 : Number(e.target.value) })} />
            </label>
          </BuilderSection>

          <BuilderSection
            id="preview"
            number={11}
            title="Preview"
            summary={previewSummary}
            description="Run the same server-side promotion preview used by the current builder before saving."
            activeSection={activeBuilderSection}
            onToggle={setActiveBuilderSection}
          >
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="text-sm font-bold text-zinc-950">Live price preview</p><p className="mt-1 text-[11px] text-zinc-500">Use a test cart to see the exact backend promotion calculation before saving.</p></div>
                <button type="button" onClick={() => void previewPromotion()} disabled={previewing || previewItems.length === 0} className="rounded-lg bg-zinc-950 px-3 py-2 text-[10px] font-semibold text-white disabled:opacity-50">{previewing ? 'Calculating…' : 'Calculate preview'}</button>
              </div>
              {previewItems.length === 0 ? <p className="mt-3 rounded-xl border border-dashed border-zinc-300 bg-white px-3 py-4 text-center text-xs text-zinc-500">Select collection products first to build a test cart.</p> : null}
              <div className="mt-3 space-y-2">
                {previewItems.map((item) => {
                  const menuItem = collectionMenu.find((candidate) => candidate._id === item.itemId);
                  if (!menuItem) return null;
                  return <div key={item.itemId} className="grid gap-2 sm:grid-cols-[1fr_1fr_90px]"><span className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-800">{menuItem.name}</span><select className={inputClass} value={item.variant} onChange={(e) => setPreviewItems((current) => current.map((entry) => entry.itemId === item.itemId ? { ...entry, variant: e.target.value } : entry))}>{menuItem.variants.map((variant) => <option key={variant.name} value={variant.name}>{variant.name} · ₹{variant.price}</option>)}</select><input className={inputClass} type="number" min="1" value={item.quantity} onChange={(e) => setPreviewItems((current) => current.map((entry) => entry.itemId === item.itemId ? { ...entry, quantity: Math.max(1, Number(e.target.value) || 1) } : entry))} /></div>;
                })}
              </div>
              {previewResult ? <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm"><div className="flex justify-between"><span>Subtotal</span><strong>₹{previewResult.subtotal.toFixed(2)}</strong></div><div className="mt-1 flex justify-between"><span>{previewResult.label || 'Discount'}</span><strong>-₹{previewResult.discount.toFixed(2)}</strong></div><div className="mt-2 flex justify-between border-t border-emerald-200 pt-2 font-bold"><span>Final</span><span>₹{previewResult.payableSubtotal.toFixed(2)}</span></div>{previewResult.rewardUnits.length || previewResult.freeItemId ? <p className="mt-2 text-xs font-semibold text-emerald-800">Reward configured and validated by backend.</p> : null}</div> : null}
            </div>

            <div className="mt-4 rounded-2xl border border-pink-100 bg-pink-50 p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-pink-600">LIVE RULE SUMMARY</p>
                  <p className="mt-1 text-sm font-bold text-zinc-950">{selectedPromotion?.name || 'Untitled promotion'}</p>
                </div>
                <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-pink-700">{promotionType}</span>
              </div>
              <div className="mt-3 grid gap-2 text-xs text-zinc-700 sm:grid-cols-2">
                <div>Collection products: <strong>{form.productIds.length}</strong></div>
                <div>Eligible selectors: <strong>{eligibleItems.length}</strong></div>
                <div>Buy selectors: <strong>{buyItems.length}</strong></div>
                <div>Get selectors: <strong>{getItems.length}</strong></div>
                <div>Bundle slots: <strong>{bundleItems.length}</strong></div>
                <div>Reward variant: <strong>{config.rewardVariant || 'Auto / N/A'}</strong></div>
              </div>
            </div>
          </BuilderSection>

          <BuilderSection
            id="save"
            number={12}
            title="Save"
            summary={saveSummary}
            description="Final review and save. The existing submit handler, backend payload, image upload, and validation flow are unchanged."
            activeSection={activeBuilderSection}
            onToggle={setActiveBuilderSection}
          >
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="grid gap-2 text-xs text-zinc-700 sm:grid-cols-2">
                <div>Collection: <strong>{form.name || 'Untitled'}</strong></div>
                <div>Products: <strong>{form.productIds.length}</strong></div>
                <div>Offer: <strong>{promotionTypeLabel}</strong></div>
                <div>Promotion: <strong>{selectedPromotion?.enabled !== false ? 'Enabled' : 'Paused'}</strong></div>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap justify-end gap-3">
              <button type="button" onClick={() => { setEditing(null); setForm({ ...emptyForm(), outletId: outletId ?? undefined }); setImageFile(null); setSearch(''); setPreviewResult(null); setActiveBuilderSection('scope'); }} className="rounded-xl border border-zinc-300 px-5 py-3 text-sm font-semibold text-zinc-800">Clear</button>
              <button type="submit" disabled={saving || !outletId} className="rounded-xl bg-zinc-950 px-5 py-3 text-sm font-semibold text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60">{saving ? 'Saving…' : editing ? 'Save collection' : 'Create collection'}</button>
            </div>
          </BuilderSection>
        </div>
      </form>
    </div>
  );
}
