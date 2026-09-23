'use client';

import {
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  createFeaturedCollection,
  deleteFeaturedCollection,
  getFeaturedCollectionMenu,
  getFeaturedCollections,
  getFeaturedCollectionSettings,
  type CollectionPromotionType,
  type FeaturedCollection,
  type FeaturedCollectionInput,
  type FeaturedCollectionSettings,
  updateFeaturedCollection,
  updateFeaturedCollectionSettings,
  uploadFeaturedCollectionImage,
} from '../lib/FeaturedCollectionsApi';
import { useAdminOutlet } from './AdminOutletProvider';

const REWARD_PROMOTION_TYPES = new Set<CollectionPromotionType>([
  'spend_threshold_free_item',
]);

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

const emptyForm = (): FeaturedCollectionInput => ({
  id: '',
  name: '',
  description: '',
  displayOrder: 0,
  showOnHome: true,
  active: true,
  productIds: [],
  promotion: {
    name: '',
    type: 'percentage',
    enabled: true,
    config: { discountValue: 20 },
  },
});

const inputClass =
  'w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-950 outline-none focus:border-pink-500 focus:ring-2 focus:ring-pink-100';

export default function FeaturedCollectionsManager() {
  const { outletId, isOwner } = useAdminOutlet();
  const [items, setItems] = useState<FeaturedCollection[]>([]);
  const [menu, setMenu] = useState<Awaited<ReturnType<typeof getFeaturedCollectionMenu>>>([]);
  const [settings, setSettings] = useState<FeaturedCollectionSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<FeaturedCollection | null>(null);
  const [form, setForm] = useState<FeaturedCollectionInput>(emptyForm());
  const [search, setSearch] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const loadRequestRef = useRef(0);

  const load = async () => {
    if (!outletId) return;
    const requestId = ++loadRequestRef.current;

    try {
      setLoading(true);
      setError(null);
      const [collections, menuItems, currentSettings] = await Promise.all([
        getFeaturedCollections(outletId),
        getFeaturedCollectionMenu(outletId),
        getFeaturedCollectionSettings(),
      ]);

      if (requestId !== loadRequestRef.current) return;

      setItems(Array.isArray(collections) ? collections : []);
      setMenu(Array.isArray(menuItems) ? menuItems.filter((item) => item.active) : []);
      setSettings(currentSettings);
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

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm(), outletId: outletId ?? undefined });
    setImageFile(null);
    setSearch('');
    setError(null);
    setNotice(null);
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
        : {
            name: '',
            type: 'percentage',
            enabled: true,
            config: { discountValue: 20 },
          },
    });
    setImageFile(null);
    setSearch('');
    setError(null);
    setNotice(null);
  };

  const toggleProduct = (id: string) => {
    setForm((current) => ({
      ...current,
      productIds: current.productIds.includes(id)
        ? current.productIds.filter((value) => value !== id)
        : [...current.productIds, id],
    }));
  };

  const updatePromotionConfig = (key: string, value: string) => {
    setForm((current) => ({
      ...current,
      promotion: current.promotion
        ? {
            ...current.promotion,
            config: {
              ...(current.promotion.config ?? {}),
              [key]: value === '' ? undefined : Number.isNaN(Number(value)) ? value : Number(value),
            },
          }
        : undefined,
    }));
  };

  const selectedRewardItemId = String(form.promotion?.config?.rewardItemId ?? '');
  const selectedRewardItem = menu.find((item) => item._id === selectedRewardItemId);
  const selectedRewardVariant = String(form.promotion?.config?.rewardVariant ?? '');

  const setRewardItem = (itemId: string) => {
    const item = menu.find((candidate) => candidate._id === itemId);
    const firstVariant = item?.variants?.[0]?.name ?? '';
    setForm((current) => ({
      ...current,
      promotion: current.promotion
        ? {
            ...current.promotion,
            config: {
              ...(current.promotion.config ?? {}),
              rewardItemId: itemId || undefined,
              rewardVariant: itemId
                ? firstVariant || undefined
                : undefined,
            },
          }
        : undefined,
    }));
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

      const payload: FeaturedCollectionInput = {
        ...form,
        outletId,
        id: form.id.trim().toLowerCase(),
        name: form.name.trim(),
        description: form.description?.trim() || undefined,
        promotion: form.promotion?.name?.trim()
          ? {
              ...form.promotion,
              name: form.promotion.name.trim(),
              config: form.promotion.config ?? {},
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
      setError(saveError instanceof Error ? saveError.message : 'Failed to save Featured Collection');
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
      {(error || notice) && (
        <div
          className={`rounded-2xl border px-4 py-3 text-sm ${
            error
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {error ?? notice}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-pink-600">CURATED HOME CONTENT</p>
              <h2 className="mt-1 text-xl font-bold text-zinc-950">Featured Collections</h2>
              <p className="mt-1 text-sm text-zinc-500">Each card is a collection of menu products with its own isolated promotion.</p>
            </div>
            <button
              type="button"
              onClick={openCreate}
              className="rounded-xl bg-zinc-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800"
            >
              New collection
            </button>
          </div>

          {loading ? (
            <div className="rounded-xl bg-zinc-50 px-4 py-8 text-center text-sm text-zinc-500">Loading…</div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-300 px-4 py-10 text-center text-sm text-zinc-500">
              No Featured Collections configured for this outlet.
            </div>
          ) : (
            <div className="space-y-3">
              {[...items]
                .sort((a, b) => a.displayOrder - b.displayOrder)
                .map((item) => (
                  <div key={item.id} className="rounded-2xl border border-zinc-200 p-4">
                    <div className="flex gap-4">
                      <div className="h-20 w-28 shrink-0 overflow-hidden rounded-xl bg-zinc-100">
                        {item.imageUrl ? (
                          <img src={item.imageUrl} alt="" className="h-full w-full object-cover" />
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-bold text-zinc-950">{item.name}</h3>
                          <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${item.active ? 'bg-emerald-100 text-emerald-700' : 'bg-zinc-100 text-zinc-500'}`}>
                            {item.active ? 'ACTIVE' : 'OFF'}
                          </span>
                          <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${item.showOnHome ? 'bg-pink-100 text-pink-700' : 'bg-zinc-100 text-zinc-500'}`}>
                            {item.showOnHome ? 'HOME' : 'HIDDEN'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-zinc-500">
                          {item.productIds.length} products · order {item.displayOrder} · {item.promotion?.type ?? 'no promotion'}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button onClick={() => openEdit(item)} className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-zinc-800">Edit</button>
                          <button
                            onClick={() => void updateFeaturedCollection(item.id, { active: !item.active }).then(() => load()).catch((e) => setError(e instanceof Error ? e.message : 'Failed to update collection'))}
                            className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-zinc-800"
                          >
                            {item.active ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            onClick={() => void updateFeaturedCollection(item.id, { showOnHome: !item.showOnHome }).then(() => load()).catch((e) => setError(e instanceof Error ? e.message : 'Failed to update collection'))}
                            className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-zinc-800"
                          >
                            {item.showOnHome ? 'Hide on home' : 'Show on home'}
                          </button>
                          <button onClick={() => void remove(item)} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700">Delete</button>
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
              <input
                className={inputClass}
                value={settings?.title ?? ''}
                onChange={(event) => setSettings((current) => current ? { ...current, title: event.target.value } : current)}
                onBlur={() => settings && void updateSettings({ title: settings.title })}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-600">Subtitle</span>
              <input
                className={inputClass}
                value={settings?.subtitle ?? ''}
                onChange={(event) => setSettings((current) => current ? { ...current, subtitle: event.target.value } : current)}
                onBlur={() => settings && void updateSettings({ subtitle: settings.subtitle })}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-600">Home card limit</span>
              <input
                type="number"
                min={1}
                max={20}
                className={inputClass}
                value={settings?.homeLimit ?? 4}
                onChange={(event) => setSettings((current) => current ? { ...current, homeLimit: Number(event.target.value) } : current)}
                onBlur={() => settings && void updateSettings({ homeLimit: settings.homeLimit })}
              />
            </label>
          </div>
        </section>
      </div>

      <form onSubmit={submit} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-pink-600">{editing ? 'EDIT' : 'CREATE'}</p>
            <h2 className="mt-1 text-xl font-bold text-zinc-950">{editing ? `Edit ${editing.name}` : 'Create Featured Collection'}</h2>
          </div>
          {editing ? (
            <button type="button" onClick={() => { setEditing(null); setForm(emptyForm()); setImageFile(null); }} className="text-sm font-semibold text-zinc-500 hover:text-zinc-900">Cancel edit</button>
          ) : null}
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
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

        <div className="mt-6 grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <section className="rounded-2xl border border-zinc-200 p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-bold text-zinc-950">Collection products</h3>
                <p className="text-xs text-zinc-500">Select existing active menu products for this collection.</p>
              </div>
              <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-600">{form.productIds.length} selected</span>
            </div>
            <input className={`${inputClass} mt-3`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search menu products…" />
            <div className="mt-3 max-h-[360px] overflow-auto rounded-xl border border-zinc-200 divide-y divide-zinc-100">
              {filteredMenu.map((item) => (
                <label key={item._id} className="flex cursor-pointer items-center gap-3 px-3 py-3 hover:bg-zinc-50">
                  <input type="checkbox" checked={form.productIds.includes(item._id)} onChange={() => toggleProduct(item._id)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-zinc-900">{item.name}</p>
                    <p className="text-xs text-zinc-500">{item.category}</p>
                  </div>
                </label>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-zinc-200 p-4">
            <h3 className="font-bold text-zinc-950">Collection promotion</h3>
            <p className="mt-1 text-xs text-zinc-500">This promotion belongs only to this collection. Customer coupons are never stacked with it.</p>

            <div className="mt-4 space-y-3">
              <input className={inputClass} value={form.promotion?.name ?? ''} onChange={(e) => setForm({ ...form, promotion: { ...(form.promotion ?? { name: '', type: 'percentage' }), name: e.target.value } })} placeholder="20% OFF Newly Launched" />
              <select className={inputClass} value={form.promotion?.type ?? 'percentage'} onChange={(e) => setForm({ ...form, promotion: { ...(form.promotion ?? { name: '', type: 'percentage' }), type: e.target.value as CollectionPromotionType } })}>
                {PROMOTION_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>

              <div className="grid grid-cols-2 gap-3">
                {[
                  ['discountValue', 'Discount value'],
                  ['buyQuantity', 'Buy quantity'],
                  ['getQuantity', 'Get quantity'],
                  ['getDiscountPercentage', 'Get discount %'],
                  ['nth', 'Nth'],
                  ['bundleQuantity', 'Bundle quantity'],
                  ['fixedPrice', 'Fixed price'],
                  ['thresholdAmount', 'Threshold amount'],
                  ['minQuantity', 'Minimum quantity'],
                  ['rewardQuantity', 'Reward quantity'],
                ].map(([key, label]) => (
                  <label key={key} className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-zinc-600">{label}</span>
                    <input
                      type="number"
                      className={inputClass}
                      value={String(form.promotion?.config?.[key] ?? '')}
                      onChange={(e) => updatePromotionConfig(key, e.target.value)}
                    />
                  </label>
                ))}
              </div>

              {REWARD_PROMOTION_TYPES.has(form.promotion?.type as CollectionPromotionType) ? (
                <>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Reward item</span>
                    <select
                      className={inputClass}
                      value={selectedRewardItemId}
                      onChange={(e) => setRewardItem(e.target.value)}
                    >
                      <option value="">Select a menu product</option>
                      {menu.map((item) => (
                        <option key={item._id} value={item._id}>
                          {item.name} · {item.category}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Reward variant</span>
                    <select
                      className={inputClass}
                      value={selectedRewardVariant}
                      disabled={!selectedRewardItem}
                      onChange={(e) => setForm({
                        ...form,
                        promotion: form.promotion
                          ? {
                              ...form.promotion,
                              config: {
                                ...(form.promotion.config ?? {}),
                                rewardVariant: e.target.value || undefined,
                              },
                            }
                          : undefined,
                      })}
                    >
                      <option value="">Cheapest variant automatically</option>
                      {selectedRewardItem?.variants?.map((variant) => (
                        <option key={variant.name} value={variant.name}>
                          {variant.name} · ₹{variant.price}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              ) : null}

              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Advanced config JSON</span>
                <textarea
                  className={`${inputClass} font-mono text-xs`}
                  rows={8}
                  value={JSON.stringify(form.promotion?.config ?? {}, null, 2)}
                  onChange={(e) => {
                    try {
                      const parsed = JSON.parse(e.target.value || '{}');
                      setForm({ ...form, promotion: { ...(form.promotion ?? { name: '', type: 'percentage' }), config: parsed } });
                      setError(null);
                    } catch {
                      setError('Advanced config JSON is invalid.');
                    }
                  }}
                />
              </label>
            </div>
          </section>
        </div>

        <div className="mt-6 flex justify-end">
          <button type="submit" disabled={saving} className="rounded-xl bg-zinc-950 px-5 py-3 text-sm font-semibold text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60">
            {saving ? 'Saving…' : editing ? 'Save collection' : 'Create collection'}
          </button>
        </div>
      </form>
    </div>
  );
}
