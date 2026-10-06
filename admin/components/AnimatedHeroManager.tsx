'use client';

import {
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import AnimatedHeroLottiePreview from './AnimatedHeroLottiePreview';
import {
  createAnimatedHero,
  createAnimatedHeroUpload,
  deleteAnimatedHero,
  getAnimatedHeroes,
  updateAnimatedHero,
  type AnimatedHero,
  type AnimatedHeroAction,
  type AnimatedHeroInput,
  type AnimatedHeroFontWeight,
  type AnimatedHeroMediaType,
  type AnimatedHeroPresentation,
} from '../lib/animatedHeroApi';

const MEDIA_OPTIONS: Array<{
  type: AnimatedHeroMediaType;
  label: string;
  accept: string;
  maxBytes: number;
  contentType: string;
}> = [
  {
    type: 'lottie-json',
    label: 'Lottie JSON',
    accept: '.json,application/json',
    maxBytes: 5 * 1024 * 1024,
    contentType: 'application/json',
  },
  {
    type: 'dotlottie',
    label: '.lottie',
    accept: '.lottie',
    maxBytes: 10 * 1024 * 1024,
    contentType: 'application/octet-stream',
  },
  {
    type: 'gif',
    label: 'GIF',
    accept: '.gif,image/gif',
    maxBytes: 8 * 1024 * 1024,
    contentType: 'image/gif',
  },
  {
    type: 'png',
    label: 'Static PNG',
    accept: '.png,image/png',
    maxBytes: 8 * 1024 * 1024,
    contentType: 'image/png',
  },
  {
    type: 'mp4',
    label: 'MP4 video',
    accept: '.mp4,video/mp4',
    maxBytes: 25 * 1024 * 1024,
    contentType: 'video/mp4',
  },
];

const DEFAULT_PRESENTATION: AnimatedHeroPresentation = {
  background: {
    type: 'solid',
    color: '#241215',
    startColor: '#241215',
    endColor: '#4B1E2B',
    angle: 90,
  },
  text: {
    alignment: 'left',
    color: '#FFFFFF',
    eyebrowColor: '#FFC4CC',
    titleColor: '#FFFFFF',
    subtitleColor: '#F0DCE0',
    titleFontSize: 28,
    titleFontWeight: '900',
    subtitleFontSize: 12,
    subtitleFontWeight: '600',
  },
  cta: {
    enabled: false,
    text: 'Order now',
    backgroundColor: '#DE1D83',
    textColor: '#FFFFFF',
    borderColor: '#DE1D83',
    borderWidth: 0,
    radius: 13,
    height: 42,
    paddingHorizontal: 16,
    paddingVertical: 8,
    fontSize: 11,
    fontWeight: '900',
    action: {type: 'menu'},
  },
  header: {
    labelColor: '#FFFFFF',
    textColor: '#FFFFFF',
    metaColor: '#E9DEE2',
    iconColor: '#FFFFFF',
    cartBackgroundColor: '#FFFFFF29',
    cartBorderColor: '#FFFFFF61',
  },
  categories: {
    labelColor: '#FFFFFF',
    iconColor: '#FFFFFF',
    iconSize: 24,
    chipBackgroundColor: '#FFFFFF16',
    chipBorderColor: '#FFFFFF26',
  },
  quickDelivery: {
    backgroundColor: '#F5F5F5',
    activeBackgroundColor: '#DE1D83',
    textColor: '#222222',
    activeTextColor: '#FFFFFF',
    iconColor: '#222222',
    activeIconColor: '#FFFFFF',
    iconBackgroundColor: '#FFFFFF',
    activeIconBackgroundColor: '#FFFFFF',
    icon: 'bicycle-outline',
    iconSize: 17,
    borderColor: '#E2E2E2',
    activeBorderColor: '#DE1D83',
    radius: 13,
  },
  takeaway: {
    backgroundColor: '#F5F5F5',
    activeBackgroundColor: '#DE1D83',
    textColor: '#222222',
    activeTextColor: '#FFFFFF',
    iconColor: '#222222',
    activeIconColor: '#FFFFFF',
    iconBackgroundColor: '#FFFFFF',
    activeIconBackgroundColor: '#FFFFFF',
    icon: 'bag-handle-outline',
    iconSize: 17,
    borderColor: '#E2E2E2',
    activeBorderColor: '#DE1D83',
    radius: 13,
  },
};

const emptyForm = (): AnimatedHeroInput => ({
  id: '',
  name: '',
  enabled: true,
  startsAt: '',
  endsAt: '',
  priority: 0,
  presentation: structuredClone(DEFAULT_PRESENTATION),
});

const toLocalInput = (value?: string) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000)
    .toISOString()
    .slice(0, 16);
};

const formatWindow = (item: AnimatedHero) => {
  const starts = item.startsAt
    ? new Date(item.startsAt).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'Any time';
  const ends = item.endsAt
    ? new Date(item.endsAt).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'No end';

  return `${starts} → ${ends}`;
};

const getSelectedMediaOption = (mediaType: AnimatedHeroMediaType) =>
  MEDIA_OPTIONS.find(item => item.type === mediaType) ?? MEDIA_OPTIONS[0];

const inferMediaType = (file: File): AnimatedHeroMediaType => {
  const name = file.name.toLowerCase();
  if (name.endsWith('.json')) return 'lottie-json';
  if (name.endsWith('.lottie')) return 'dotlottie';
  if (name.endsWith('.gif')) return 'gif';
  if (name.endsWith('.png')) return 'png';
  if (name.endsWith('.mp4')) return 'mp4';
  throw new Error('Unsupported hero file. Use Lottie JSON, .lottie, GIF, static PNG or MP4.');
};

const normalizeHex = (value: string | undefined, fallback = '#FFFFFF') => {
  const normalized = value ?? '';
  return /^#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?$/.test(normalized)
    ? normalized.toUpperCase()
    : fallback;
};

const toCssGradientAngle = (angle = 90) =>
  ((angle + 90) % 360 + 360) % 360;

const hexToRgb = (hex: string) => {
  const value = normalizeHex(hex).slice(1);
  return `${parseInt(value.slice(0, 2), 16)}, ${parseInt(
    value.slice(2, 4),
    16,
  )}, ${parseInt(value.slice(4, 6), 16)}`;
};

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: string;
  onChange: (next: string) => void;
}) {
  const safe = normalizeHex(value ?? '#FFFFFF');
  const pickerValue = safe.slice(0, 7);
  return (
    <div className="space-y-2">
      <label className="text-sm font-bold text-zinc-700">{label}</label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="color"
          value={pickerValue}
          onChange={event => onChange(event.target.value.toUpperCase())}
          className="h-10 w-12 cursor-pointer rounded-xl border border-zinc-200 bg-white p-1"
          aria-label={`${label} color picker`}
        />
        <input
          value={value ?? ''}
          onChange={event => onChange(event.target.value)}
          className="w-36 rounded-xl border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-pink-400"
          placeholder="#FFFFFF"
          inputMode="text"
        />
        <span
          className="rounded-xl px-3 py-2 text-xs font-semibold"
          style={{
            backgroundColor: `${safe.slice(0, 7)}20`,
            color: safe.slice(0, 7),
          }}
        >
          RGB {hexToRgb(safe)}
        </span>
      </div>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
}: {
  label: string;
  value?: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <label className="space-y-2">
      <span className="text-sm font-bold text-zinc-700">{label}</span>
      <input
        type="number"
        value={value ?? 0}
        min={min}
        max={max}
        step={step}
        onChange={event => onChange(Number(event.target.value))}
        className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-pink-400"
      />
    </label>
  );
}

function PreviewMedia({url, mediaType}: {url: string; mediaType: AnimatedHeroMediaType | null}) {
  if (!url || !mediaType) {
    return (
      <div className="flex h-full items-center justify-center text-xs font-bold text-white/70">
        Select a media file
      </div>
    );
  }

  if (mediaType === 'png' || mediaType === 'gif') {
    return (
      <div className="relative h-full w-full overflow-hidden">
        <img src={url} alt="Hero preview backdrop" className="absolute inset-0 h-full w-full scale-105 object-contain opacity-20 blur-md" />
        <img src={url} alt="Hero preview" className="relative h-full w-full object-contain" />
      </div>
    );
  }

  if (mediaType === 'mp4') {
    return (
      <div className="relative h-full w-full overflow-hidden">
        <video src={url} autoPlay loop muted playsInline className="relative h-full w-full object-contain" />
      </div>
    );
  }

  return <AnimatedHeroLottiePreview url={url} />;
}

const PREVIEW_ICON_GLYPHS: Record<string, string> = {
  'pizza-outline': '🍕',
  'restaurant-outline': '🍽️',
  'cafe-outline': '☕',
  'ice-cream-outline': '🍦',
  'bicycle-outline': '🚲',
  'bag-handle-outline': '🛍️',
  'cart-outline': '🛒',
  'location-outline': '📍',
  'flame-outline': '🔥',
  'heart-outline': '♥',
  'sparkles-outline': '✦',
};

const PREVIEW_ICON_PATHS: Record<string, Array<{d: string; fill?: string}>> = {
  'pizza-outline': [{d: 'M4 4c7-2 13 1 16 5L5 20C3 13 3 8 4 4Z'}, {d: 'M8 8h.01'}, {d: 'M12 11h.01'}, {d: 'M9 16h.01'}],
  'restaurant-outline': [{d: 'M4 8h16M6 5c0 9 12 9 12 0M9 13v6M15 13v6'}],
  'cafe-outline': [{d: 'M5 7h11v7a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V7Z'}, {d: 'M16 9h2a2 2 0 0 1 0 4h-2M7 4h7'}],
  'ice-cream-outline': [{d: 'M6 12l6 9 6-9'}, {d: 'M7 12a5 5 0 1 1 10 0H7Z'}],
  'bicycle-outline': [{d: 'M5 17a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'}, {d: '19 17a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'}, {d: '8 11h4l3 6M9 11l3-4 3 4M12 7h-2'}],
  'bag-handle-outline': [{d: 'M5 8h14l-1 12H6L5 8Z'}, {d: '9 8V6a3 3 0 0 1 6 0v2'}],
  'cart-outline': [{d: '4 5h2l2 10h9l2-7H7'}, {d: '10 19h.01M17 19h.01'}],
  'location-outline': [{d: '12 21s6-5.5 6-11a6 6 0 1 0-12 0c0 5.5 6 11 6 11Z'}, {d: '12 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'}],
  'flame-outline': [{d: '12 22c4 0 7-3 7-7 0-5-4-6-5-11-3 2-4 4-4 7 0 2 1 3 2 4 1-1 1-2 1-3 0-2-2-3-3-7-4 3-5 6-5 10 0 4 3 7 7 7Z'}],
  'heart-outline': [{d: '12 20S5 16 5 10a4 4 0 0 1 7-3 4 4 0 0 1 7 3c0 6-7 10-7 10Z'}],
  'sparkles-outline': [{d: '12 3v5M12 16v5M3 12h5M16 12h5'}, {d: '5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3'}],
};

function getPreviewIconName(
  category: string,
  name: string,
  fallback: string,
  overrides?: Array<{key: string; icon: string}>,
): string {
  const normalize = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  const keys = [normalize(category), normalize(name)].filter(Boolean);
  return (
    overrides?.find(item => keys.includes(normalize(item.key)))?.icon?.trim() ||
    fallback
  );
}

function PreviewIcon({name, color = '#222222', size = 18}: {name: string; color?: string; size?: number}) {
  const paths = PREVIEW_ICON_PATHS[name] ?? [];
  if (paths.length === 0) {
    return <span style={{color, fontSize: Math.max(10, size - 2), lineHeight: 1}}>{PREVIEW_ICON_GLYPHS[name] ?? '◎'}</span>;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths.map((path, index) => path.fill ? (
        <path key={index} d={path.d} fill={path.fill} stroke="none" />
      ) : (
        <path key={index} d={path.d} />
      ))}
    </svg>
  );
}

const cssVisualBackground = (
  config: AnimatedHeroPresentation['quickDelivery'],
  active: boolean,
): string => {
  if (!config || config.backgroundType !== 'gradient') {
    return normalizeHex(
      active ? config?.activeBackgroundColor ?? config?.buttonBackgroundColor ?? '#DE1D83' : config?.backgroundColor ?? config?.buttonBackgroundColor ?? '#F5F5F5',
      active ? '#DE1D83' : '#F5F5F5',
    );
  }

  const start = normalizeHex(
    active ? config.activeGradientStartColor : config.gradientStartColor,
    normalizeHex(active ? config.activeBackgroundColor : config.backgroundColor, active ? '#DE1D83' : '#F5F5F5'),
  );
  const end = normalizeHex(
    active ? config.activeGradientEndColor : config.gradientEndColor,
    start,
  );
  const angle = toCssGradientAngle(active ? config.activeGradientAngle ?? config.gradientAngle ?? 90 : config.gradientAngle ?? 90);
  return `linear-gradient(${angle}deg, ${start}, ${end})`;
};

function previewHeroHeight(
  viewportHeight: number,
  topInset: number,
  bottomInset: number,
): number {
  const safeAreaHeight = Math.max(1, viewportHeight - topInset - bottomInset);
  return Math.max(1, Math.round(topInset + safeAreaHeight * 0.5));
}

function PreviewFrame({
  width,
  viewportHeight,
  presentation,
  mediaUrl,
  mediaType,
}: {
  width: number;
  viewportHeight: number;
  presentation: AnimatedHeroPresentation;
  mediaUrl: string;
  mediaType: AnimatedHeroMediaType | null;
}) {
  const background = presentation.background;
  const isGradient = background?.type === 'gradient';
  const heroBackground = isGradient
    ? `linear-gradient(${toCssGradientAngle(background?.angle ?? 90)}deg, ${normalizeHex(background?.startColor ?? background?.color ?? '#241215')}, ${normalizeHex(background?.endColor ?? background?.color ?? '#4B1E2B')})`
    : normalizeHex(background?.color ?? '#241215');
  const text = presentation.text;
  const cta = presentation.cta;
  const delivery = presentation.quickDelivery;
  const takeaway = presentation.takeaway;

  return (
    <div
      className="overflow-hidden rounded-[28px] border border-zinc-200 bg-white shadow-sm"
      style={{width, maxWidth: '100%'}}
    >
      <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
        <div>
          <div
            className="text-[9px] font-black"
            style={{color: presentation.header?.labelColor ?? '#555'}}
          >
            DELIVERY
          </div>
          <div
            className="text-xs font-black"
            style={{color: presentation.header?.textColor ?? '#222'}}
          >
            Chandmari Chowk
          </div>
          <div
            className="mt-0.5 text-[9px] font-semibold"
            style={{color: presentation.header?.metaColor ?? '#777'}}
          >
            20 min · 1.5 km away
          </div>
        </div>
        <div
          className="rounded-xl border px-3 py-2 text-[10px] font-black"
          style={{
            backgroundColor: presentation.header?.cartBackgroundColor ?? '#F4F4F4',
            borderColor: presentation.header?.cartBorderColor ?? '#E3E3E3',
            color: presentation.header?.iconColor ?? '#222',
          }}
        >
          CART
        </div>
      </div>

      <div className="flex gap-2 overflow-hidden border-b border-zinc-100 px-3 py-3">
        {[
          {category: 'Pizza', name: 'Pizza'},
          {category: 'Momos', name: 'Momos'},
          {category: 'Pasta', name: 'Pasta'},
          {category: 'Drinks', name: 'Drinks'},
        ].map((item, index) => (
          <div key={item.name} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <div
              className="flex h-9 w-12 items-center justify-center rounded-2xl border text-[10px] font-black"
              style={{
                backgroundColor: presentation.categories?.chipBackgroundColor ?? '#F5F5F5',
                borderColor: presentation.categories?.chipBorderColor ?? '#E4E4E4',
                color: presentation.categories?.iconColor ?? '#222',
              }}
            >
              <PreviewIcon
                name={getPreviewIconName(
                  item.category,
                  item.name,
                  ['pizza-outline', 'restaurant-outline', 'cafe-outline', 'ice-cream-outline'][index],
                  presentation.categories?.iconOverrides,
                )}
                color={presentation.categories?.iconColor ?? '#222'}
                size={presentation.categories?.iconSize ?? 24}
              />
            </div>
            <span
              className="max-w-full truncate text-[9px] font-black"
              style={{color: presentation.categories?.labelColor ?? '#222'}}
            >
              {item.name}
            </span>
          </div>
        ))}
      </div>

      <div
        className="relative overflow-hidden"
        style={{
          height: previewHeroHeight(viewportHeight, 24, 0),
          background: heroBackground,
          borderWidth: background?.borderWidth ?? 0,
          borderStyle: 'solid',
          borderColor: normalizeHex(background?.borderColor ?? 'transparent', 'transparent'),
          borderRadius: background?.radius ?? 0,
        }}
      >
        <PreviewMedia url={mediaUrl} mediaType={mediaType} />
        {(text || cta) ? (
          <div
            className={`absolute inset-0 flex flex-col justify-center px-4 ${
              text?.alignment === 'center'
                ? 'items-center text-center'
                : text?.alignment === 'right'
                  ? 'items-end text-right'
                  : 'items-start text-left'
            }`}
          >
            {text?.eyebrow ? (
              <div
                className="text-[9px] font-black uppercase tracking-[0.16em]"
                style={{
                  color: normalizeHex(text.eyebrowColor ?? text.color ?? '#FFFFFF'),
                  fontSize: text.eyebrowFontSize ?? 10,
                  fontWeight: text.eyebrowFontWeight ?? 900,
                  fontFamily: text.fontFamily || undefined,
                }}
              >
                {text.eyebrow}
              </div>
            ) : null}
            {text?.title ? (
              <div
                className="mt-1 font-black leading-none"
                style={{
                  color: normalizeHex(text.titleColor ?? text.color ?? '#FFFFFF'),
                  fontSize: text.titleFontSize ?? 28,
                  fontWeight: text.titleFontWeight ?? 900,
                  fontFamily: text.fontFamily || undefined,
                }}
              >
                {text.title}
              </div>
            ) : null}
            {text?.subtitle ? (
              <div
                className="mt-2 max-w-[85%] text-[10px] font-semibold"
                style={{
                  color: normalizeHex(text.subtitleColor ?? text.color ?? '#FFFFFF'),
                  fontSize: text.subtitleFontSize ?? 12,
                  fontWeight: text.subtitleFontWeight ?? 600,
                  fontFamily: text.fontFamily || undefined,
                }}
              >
                {text.subtitle}
              </div>
            ) : null}
            {cta?.enabled !== false && cta?.text ? (
              <div
                className="mt-3 inline-flex items-center justify-center font-black"
                style={{
                  backgroundColor: normalizeHex(cta.backgroundColor ?? '#DE1D83'),
                  color: normalizeHex(cta.textColor ?? '#FFFFFF'),
                  borderColor: normalizeHex(cta.borderColor ?? '#DE1D83'),
                  borderWidth: cta.borderWidth ?? 0,
                  borderRadius: cta.radius ?? 13,
                  minHeight: cta.height ?? 42,
                  padding: `${cta.paddingVertical ?? 8}px ${cta.paddingHorizontal ?? 16}px`,
                  minWidth: 'fit-content',
                  fontSize: cta.fontSize ?? 11,
                  fontWeight: cta.fontWeight ?? 900,
                  fontFamily: text?.fontFamily || undefined,
                }}
              >
                {cta.text}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2 px-3 py-3">
        <div
          className="rounded-2xl border px-3 py-3 text-[10px] font-black"
          style={{
            background: cssVisualBackground(delivery, true),
            borderColor: delivery?.buttonBorderColor ?? delivery?.activeBorderColor ?? '#DE1D83',
            borderWidth: delivery?.buttonBorderWidth ?? 1,
            color: delivery?.buttonTextColor ?? delivery?.activeTextColor ?? '#FFFFFF',
            borderRadius: delivery?.buttonRadius ?? delivery?.radius ?? 13,
          }}
        >
          <span className="mr-2 flex items-center"><PreviewIcon name={delivery?.icon ?? 'bicycle-outline'} color={delivery?.activeIconColor ?? delivery?.buttonTextColor ?? '#FFFFFF'} size={delivery?.iconSize ?? 17} /></span>
          {delivery?.buttonText ?? 'Quick Delivery'}
        </div>
        <div
          className="rounded-2xl border px-3 py-3 text-[10px] font-black"
          style={{
            background: cssVisualBackground(takeaway, false),
            borderColor: takeaway?.buttonBorderColor ?? takeaway?.borderColor ?? '#E2E2E2',
            borderWidth: takeaway?.buttonBorderWidth ?? 1,
            color: takeaway?.buttonTextColor ?? takeaway?.textColor ?? '#222222',
            borderRadius: takeaway?.buttonRadius ?? takeaway?.radius ?? 13,
          }}
        >
          <span className="mr-2 flex items-center"><PreviewIcon name={takeaway?.icon ?? 'bag-handle-outline'} color={takeaway?.iconColor ?? takeaway?.buttonTextColor ?? '#222222'} size={takeaway?.iconSize ?? 17} /></span>
          {takeaway?.buttonText ?? 'Take Away'}
        </div>
      </div>
    </div>
  );
}

export default function AnimatedHeroManager() {
  const [items, setItems] = useState<AnimatedHero[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<AnimatedHero | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<AnimatedHeroInput>(emptyForm());
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const loadRequestRef = useRef(0);

  useEffect(() => {
    if (!mediaFile) {
      setPreviewUrl(editing?.mediaUrl ?? '');
      return;
    }

    const url = URL.createObjectURL(mediaFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [editing?.mediaUrl, mediaFile]);

  const load = async () => {
    const requestId = ++loadRequestRef.current;

    try {
      setLoading(true);
      setError(null);
      const heroes = await getAnimatedHeroes();
      if (requestId !== loadRequestRef.current) return;
      setItems(Array.isArray(heroes) ? heroes : []);
    } catch (e) {
      if (requestId !== loadRequestRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to load animated heroes');
    } finally {
      if (requestId === loadRequestRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const liveHero = useMemo(
    () =>
      items
        .filter(item => item.active)
        .sort((a, b) => Number(b.priority ?? 0) - Number(a.priority ?? 0))[0] ?? null,
    [items],
  );

  const presentation = form.presentation ?? DEFAULT_PRESENTATION;

  const updatePresentation = (patch: Partial<AnimatedHeroPresentation>) => {
    setForm(current => ({
      ...current,
      presentation: {
        ...DEFAULT_PRESENTATION,
        ...(current.presentation ?? {}),
        ...patch,
      },
    }));
  };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setMediaFile(null);
    setError(null);
    setNotice(null);
    setShowForm(true);
  };

  const openEdit = (item: AnimatedHero) => {
    setEditing(item);
    setForm({
      id: item.id,
      name: item.name,
      enabled: item.enabled,
      startsAt: toLocalInput(item.startsAt),
      endsAt: toLocalInput(item.endsAt),
      priority: Number(item.priority ?? 0),
      presentation: {
        ...DEFAULT_PRESENTATION,
        ...(item.presentation ?? {}),
      },
    });
    setMediaFile(null);
    setError(null);
    setNotice(null);
    setShowForm(true);
  };

  const closeForm = () => {
    if (saving) return;
    setShowForm(false);
    setEditing(null);
    setMediaFile(null);
    setForm(emptyForm());
  };

  const validateStaticPng = async (file: File) => {
    if (file.type && file.type !== 'image/png') {
      throw new Error('Static hero images must be PNG files. APNG/animated PNG is not supported.');
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length < 33) throw new Error('PNG file is too small or corrupt');
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (!signature.every((value, index) => bytes[index] === value)) {
      throw new Error('Selected file is not a valid PNG');
    }

    let offset = 8;
    let width = 0;
    let height = 0;
    while (offset + 12 <= bytes.length) {
      const length =
        bytes[offset] * 0x1000000 +
        bytes[offset + 1] * 0x10000 +
        bytes[offset + 2] * 0x100 +
        bytes[offset + 3];
      const type = String.fromCharCode(
        bytes[offset + 4],
        bytes[offset + 5],
        bytes[offset + 6],
        bytes[offset + 7],
      );

      if (offset + 12 + length > bytes.length) {
        throw new Error('PNG file has invalid chunk data');
      }

      if (type === 'IHDR' && length >= 8) {
        width =
          bytes[offset + 8] * 0x1000000 +
          bytes[offset + 9] * 0x10000 +
          bytes[offset + 10] * 0x100 +
          bytes[offset + 11];
        height =
          bytes[offset + 12] * 0x1000000 +
          bytes[offset + 13] * 0x10000 +
          bytes[offset + 14] * 0x100 +
          bytes[offset + 15];
      }

      if (type === 'acTL') {
        throw new Error('APNG/animated PNG is not supported. Upload a static PNG.');
      }

      offset += 12 + length;
      if (type === 'IEND') break;
    }

    if (!width || !height) throw new Error('PNG dimensions could not be read');
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();

    try {
      setSaving(true);
      setError(null);
      setNotice(null);

      if (!form.id?.trim()) throw new Error('Hero ID is required');
      if (!form.name?.trim()) throw new Error('Hero name is required');

      const mediaType = mediaFile ? inferMediaType(mediaFile) : null;
      const mediaOption = mediaType ? getSelectedMediaOption(mediaType) : null;

      if (mediaFile && mediaOption && mediaFile.size > mediaOption.maxBytes) {
        throw new Error(
          `${mediaOption.label} must be ${Math.round(mediaOption.maxBytes / (1024 * 1024))} MB or smaller`,
        );
      }

      if (mediaFile && mediaType === 'png') {
        await validateStaticPng(mediaFile);
      }

      const payload: AnimatedHeroInput = {
        id: form.id.trim(),
        name: form.name.trim(),
        enabled: form.enabled !== false,
        startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : undefined,
        endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : undefined,
        priority: Number(form.priority ?? 0),
        presentation: form.presentation,
      };

      const uploadMedia = async (heroId: string) => {
        if (!mediaFile || !mediaType || !mediaOption) return null;

        const upload = await createAnimatedHeroUpload(
          heroId,
          mediaType,
          mediaOption.contentType,
        );

        const putResponse = await fetch(upload.uploadUrl, {
          method: 'PUT',
          headers: {'Content-Type': upload.contentType},
          body: mediaFile,
        });

        if (!putResponse.ok) {
          throw new Error(`Failed to upload the ${mediaOption.label} to R2`);
        }

        return {
          assetKey: upload.assetKey,
          mediaType,
          contentType: upload.contentType,
        };
      };

      let finalSaved: AnimatedHero;

      if (!editing) {
        if (!mediaFile) {
          finalSaved = await createAnimatedHero(payload);
        } else {
          // Keep a media-backed draft disabled until the binary has been
          // uploaded and committed. The requested presentation becomes
          // active only after both halves of the save complete.
          const draft = await createAnimatedHero({
            ...payload,
            enabled: false,
          });
          try {
            const uploaded = await uploadMedia(draft.id);
            finalSaved = await updateAnimatedHero(
              draft.id,
              uploaded ? {...payload, ...uploaded} : payload,
            );
          } catch (saveError) {
            try {
              await deleteAnimatedHero(draft.id);
            } catch {
              // Preserve a disabled draft rather than surfacing a second
              // failure that would hide the primary save error.
            }
            throw saveError;
          }
        }
      } else if (!mediaFile) {
        finalSaved = await updateAnimatedHero(editing.id, payload);
      } else {
        // Upload to an immutable new key first. The customer continues to see
        // the old Mongo reference until one PATCH switches the media reference
        // and presentation together. This prevents an exposed media/config
        // mismatch between the two separate save operations.
        const uploaded = await uploadMedia(editing.id);
        finalSaved = await updateAnimatedHero(
          editing.id,
          uploaded ? {...payload, ...uploaded} : payload,
        );
      }

      setItems(current => [
        finalSaved,
        ...current.filter(item => item.id !== finalSaved.id),
      ]);
      setNotice(
        mediaFile
          ? `${mediaOption?.label ?? 'Media'} uploaded and saved.`
          : 'Animated hero settings saved.',
      );
      setShowForm(false);
      setEditing(null);
      setMediaFile(null);
      setForm(emptyForm());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save animated hero');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: AnimatedHero) => {
    if (!window.confirm(`Delete animated hero “${item.name}”?`)) return;

    try {
      setDeletingId(item.id);
      setError(null);
      setNotice(null);
      await deleteAnimatedHero(item.id);
      setItems(current => current.filter(entry => entry.id !== item.id));
      setNotice('Animated hero deleted.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete animated hero');
    } finally {
      setDeletingId(null);
    }
  };

  const mediaTypeForPreview = mediaFile ? inferMediaType(mediaFile) : editing?.mediaType ?? null;

  return (
    <div className="space-y-6">
      {notice ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {error}
        </div>
      ) : null}

      <div className="flex flex-col gap-4 rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-pink-600">ANIMATED HERO</p>
          <h2 className="mt-1 text-xl font-black text-zinc-900">Home hero animation</h2>
          <p className="mt-1 max-w-2xl text-sm text-zinc-500">
            Upload Lottie, .lottie, GIF, static PNG or MP4 media and control only the hero-area presentation.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="rounded-2xl bg-[#cf1f68] px-5 py-3 text-sm font-black text-white shadow-[0_8px_24px_rgba(207,31,104,0.20)] transition hover:opacity-90"
        >
          + New animated hero
        </button>
      </div>

      {liveHero ? (
        <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-emerald-700">LIVE NOW</p>
          <h3 className="mt-1 text-lg font-black text-emerald-950">{liveHero.name}</h3>
          <p className="mt-1 text-sm text-emerald-800">
            {liveHero.id} · {liveHero.mediaType} · priority {liveHero.priority}
          </p>
        </div>
      ) : null}

      {showForm ? (
        <form onSubmit={submit} className="space-y-6 rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-black text-zinc-900">{editing ? 'Edit animated hero' : 'Create animated hero'}</h3>
              <p className="mt-1 text-sm text-zinc-500">Animation-area controls only. Global app theme and business logic remain untouched.</p>
            </div>
            <button type="button" onClick={closeForm} className="text-sm font-bold text-zinc-500">Close</button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-2">
              <span className="text-sm font-bold text-zinc-700">Hero ID</span>
              <input
                value={form.id}
                disabled={Boolean(editing)}
                onChange={event => setForm(value => ({...value, id: event.target.value}))}
                className="w-full rounded-2xl border border-zinc-200 px-4 py-3 outline-none focus:border-pink-400"
                placeholder="home-hero-01"
              />
            </label>
            <label className="space-y-2">
              <span className="text-sm font-bold text-zinc-700">Name</span>
              <input
                value={form.name}
                onChange={event => setForm(value => ({...value, name: event.target.value}))}
                className="w-full rounded-2xl border border-zinc-200 px-4 py-3 outline-none focus:border-pink-400"
                placeholder="Ganesh Chaturthi Hero"
              />
            </label>
            <label className="space-y-2">
              <span className="text-sm font-bold text-zinc-700">Starts</span>
              <input
                type="datetime-local"
                value={form.startsAt ?? ''}
                onChange={event => setForm(value => ({...value, startsAt: event.target.value}))}
                className="w-full rounded-2xl border border-zinc-200 px-4 py-3 outline-none focus:border-pink-400"
              />
            </label>
            <label className="space-y-2">
              <span className="text-sm font-bold text-zinc-700">Ends</span>
              <input
                type="datetime-local"
                value={form.endsAt ?? ''}
                onChange={event => setForm(value => ({...value, endsAt: event.target.value}))}
                className="w-full rounded-2xl border border-zinc-200 px-4 py-3 outline-none focus:border-pink-400"
              />
            </label>
            <NumberField
              label="Priority"
              value={Number(form.priority ?? 0)}
              onChange={next => setForm(value => ({...value, priority: next}))}
            />
            <label className="flex items-center gap-3 rounded-2xl border border-zinc-200 px-4 py-3">
              <input
                type="checkbox"
                checked={form.enabled !== false}
                onChange={event => setForm(value => ({...value, enabled: event.target.checked}))}
              />
              <span className="text-sm font-bold text-zinc-700">Enabled</span>
            </label>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
            <div className="space-y-6">
              <label className="block space-y-2">
                <span className="text-sm font-bold text-zinc-700">Hero media</span>
                <input
                  key={mediaFile?.name ?? 'empty'}
                  type="file"
                  accept={MEDIA_OPTIONS.map(item => item.accept).join(',')}
                  onChange={event => setMediaFile(event.target.files?.[0] ?? null)}
                  className="block w-full rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-5 text-sm"
                />
                <p className="text-xs text-zinc-500">
                  Lottie JSON ≤ 5 MB · .lottie ≤ 10 MB · GIF ≤ 8 MB · static PNG ≤ 8 MB · MP4 ≤ 25 MB. APNG is rejected.
                </p>
              </label>

              <details open className="rounded-2xl border border-zinc-200 p-4">
                <summary className="cursor-pointer text-sm font-black text-zinc-900">Background</summary>
                <div className="mt-4 space-y-4">
                  <select
                    value={presentation.background?.type ?? 'solid'}
                    onChange={event => updatePresentation({background: {...presentation.background, type: event.target.value === 'gradient' ? 'gradient' : 'solid'}})}
                    className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm"
                  >
                    <option value="solid">Solid</option>
                    <option value="gradient">Gradient</option>
                  </select>
                  <ColorField
                    label="Solid / fallback color"
                    value={presentation.background?.color}
                    onChange={color => updatePresentation({background: {...presentation.background, color}})}
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <ColorField
                      label="Gradient start"
                      value={presentation.background?.startColor}
                      onChange={color => updatePresentation({background: {...presentation.background, startColor: color}})}
                    />
                    <ColorField
                      label="Gradient end"
                      value={presentation.background?.endColor}
                      onChange={color => updatePresentation({background: {...presentation.background, endColor: color}})}
                    />
                  </div>
                  <NumberField
                    label="Gradient angle"
                    value={presentation.background?.angle ?? 90}
                    onChange={angle => updatePresentation({background: {...presentation.background, angle}})}
                    min={0}
                    max={360}
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <ColorField label="Hero border" value={presentation.background?.borderColor} onChange={color => updatePresentation({background: {...presentation.background, borderColor: color}})} />
                    <NumberField label="Hero border width" value={presentation.background?.borderWidth ?? 0} onChange={borderWidth => updatePresentation({background: {...presentation.background, borderWidth}})} min={0} max={8} />
                  </div>
                  <NumberField label="Hero radius" value={presentation.background?.radius ?? 0} onChange={radius => updatePresentation({background: {...presentation.background, radius}})} min={0} max={40} />
                </div>
              </details>

              <details open className="rounded-2xl border border-zinc-200 p-4">
                <summary className="cursor-pointer text-sm font-black text-zinc-900">Hero text</summary>
                <div className="mt-4 grid gap-4">
                  <label className="space-y-2"><span className="text-sm font-bold text-zinc-700">Eyebrow</span><input value={presentation.text?.eyebrow ?? ''} onChange={event => updatePresentation({text: {...presentation.text, eyebrow: event.target.value}})} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" /></label>
                  <label className="space-y-2"><span className="text-sm font-bold text-zinc-700">Title</span><input value={presentation.text?.title ?? ''} onChange={event => updatePresentation({text: {...presentation.text, title: event.target.value}})} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" /></label>
                  <label className="space-y-2"><span className="text-sm font-bold text-zinc-700">Subtitle</span><textarea value={presentation.text?.subtitle ?? ''} onChange={event => updatePresentation({text: {...presentation.text, subtitle: event.target.value}})} rows={3} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" /></label>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <ColorField label="Base text color" value={presentation.text?.color} onChange={color => updatePresentation({text: {...presentation.text, color}})} />
                    <ColorField label="Title color" value={presentation.text?.titleColor} onChange={color => updatePresentation({text: {...presentation.text, titleColor: color}})} />
                    <ColorField label="Subtitle color" value={presentation.text?.subtitleColor} onChange={color => updatePresentation({text: {...presentation.text, subtitleColor: color}})} />
                    <ColorField label="Eyebrow color" value={presentation.text?.eyebrowColor} onChange={color => updatePresentation({text: {...presentation.text, eyebrowColor: color}})} />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <select value={presentation.text?.alignment ?? 'left'} onChange={event => updatePresentation({text: {...presentation.text, alignment: event.target.value as 'left' | 'center' | 'right'}})} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select>
                    <NumberField label="Title size" value={presentation.text?.titleFontSize ?? 28} onChange={value => updatePresentation({text: {...presentation.text, titleFontSize: value}})} min={14} max={48} />
                    <NumberField label="Subtitle size" value={presentation.text?.subtitleFontSize ?? 12} onChange={value => updatePresentation({text: {...presentation.text, subtitleFontSize: value}})} min={8} max={24} />
                    <select value={presentation.text?.titleFontWeight ?? '900'} onChange={event => updatePresentation({text: {...presentation.text, titleFontWeight: event.target.value as AnimatedHeroFontWeight}})} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="600">Title 600</option><option value="700">Title 700</option><option value="800">Title 800</option><option value="900">Title 900</option></select>
                    <select value={presentation.text?.subtitleFontWeight ?? '600'} onChange={event => updatePresentation({text: {...presentation.text, subtitleFontWeight: event.target.value as AnimatedHeroFontWeight}})} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="400">Subtitle 400</option><option value="500">Subtitle 500</option><option value="600">Subtitle 600</option><option value="700">Subtitle 700</option></select>
                  </div>
                  <label className="space-y-2"><span className="text-sm font-bold text-zinc-700">Font family (native-supported names only)</span><input value={presentation.text?.fontFamily ?? ''} onChange={event => updatePresentation({text: {...presentation.text, fontFamily: event.target.value}})} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" placeholder="Optional" /></label>
                </div>
              </details>

              <details open className="rounded-2xl border border-zinc-200 p-4">
                <summary className="cursor-pointer text-sm font-black text-zinc-900">CTA + destination</summary>
                <div className="mt-4 grid gap-4">
                  <label className="flex items-center gap-3 text-sm font-bold text-zinc-700"><input type="checkbox" checked={presentation.cta?.enabled !== false} onChange={event => updatePresentation({cta: {...presentation.cta, enabled: event.target.checked}})} /> Show CTA</label>
                  <input value={presentation.cta?.text ?? ''} onChange={event => updatePresentation({cta: {...presentation.cta, text: event.target.value}})} placeholder="CTA text" className="rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <ColorField label="CTA background" value={presentation.cta?.backgroundColor} onChange={color => updatePresentation({cta: {...presentation.cta, backgroundColor: color}})} />
                    <ColorField label="CTA text" value={presentation.cta?.textColor} onChange={color => updatePresentation({cta: {...presentation.cta, textColor: color}})} />
                    <ColorField label="CTA border" value={presentation.cta?.borderColor} onChange={color => updatePresentation({cta: {...presentation.cta, borderColor: color}})} />
                    <NumberField label="Border width" value={presentation.cta?.borderWidth ?? 0} onChange={value => updatePresentation({cta: {...presentation.cta, borderWidth: value}})} min={0} max={8} />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <NumberField label="Radius" value={presentation.cta?.radius ?? 13} onChange={value => updatePresentation({cta: {...presentation.cta, radius: value}})} min={0} max={40} />
                    <NumberField label="Height" value={presentation.cta?.height ?? 42} onChange={value => updatePresentation({cta: {...presentation.cta, height: value}})} min={30} max={72} />
                    <NumberField label="Font size" value={presentation.cta?.fontSize ?? 11} onChange={value => updatePresentation({cta: {...presentation.cta, fontSize: value}})} min={8} max={24} />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <select
                      value={presentation.cta?.action?.type ?? 'menu'}
                      onChange={event => {
                        const type = event.target.value as AnimatedHeroAction['type'];
                        const currentValue =
                          presentation.cta?.action &&
                          ('value' in presentation.cta.action)
                            ? presentation.cta.action.value
                            : '';
                        const next: AnimatedHeroAction =
                          type === 'category' || type === 'external-url'
                            ? {type, value: currentValue}
                            : {type};
                        updatePresentation({cta: {...presentation.cta, action: next}});
                      }}
                      className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"
                    >
                      <option value="menu">Open Menu</option>
                      <option value="category">Open Category</option>
                      <option value="cart">Open Cart</option>
                      <option value="orders">Open Orders</option>
                      <option value="external-url">Open HTTPS URL</option>
                    </select>
                    {presentation.cta?.action?.type === 'category' || presentation.cta?.action?.type === 'external-url' ? (
                      <input value={presentation.cta.action.value} onChange={event => updatePresentation({cta: {...presentation.cta, action: {type: presentation.cta?.action?.type ?? 'category', value: event.target.value}}})} placeholder={presentation.cta.action.type === 'category' ? 'Category e.g. Pizza' : 'https://...'} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                    ) : <div className="rounded-xl bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-500">Uses existing safe app navigation.</div>}
                  </div>
                </div>
              </details>

              <details className="rounded-2xl border border-zinc-200 p-4">
                <summary className="cursor-pointer text-sm font-black text-zinc-900">Header + Categories</summary>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <ColorField label="Header text" value={presentation.header?.textColor} onChange={color => updatePresentation({header: {...presentation.header, textColor: color}})} />
                  <ColorField label="Header label" value={presentation.header?.labelColor} onChange={color => updatePresentation({header: {...presentation.header, labelColor: color}})} />
                  <ColorField label="Header meta" value={presentation.header?.metaColor} onChange={color => updatePresentation({header: {...presentation.header, metaColor: color}})} />
                  <ColorField label="Header icon" value={presentation.header?.iconColor} onChange={color => updatePresentation({header: {...presentation.header, iconColor: color}})} />
                  <ColorField label="Category icon" value={presentation.categories?.iconColor} onChange={color => updatePresentation({categories: {...presentation.categories, iconColor: color}})} />
                  <NumberField label="Category icon size" value={presentation.categories?.iconSize ?? 24} onChange={value => updatePresentation({categories: {...presentation.categories, iconSize: value}})} min={12} max={40} />
                  <ColorField label="Category label" value={presentation.categories?.labelColor} onChange={color => updatePresentation({categories: {...presentation.categories, labelColor: color}})} />
                  <ColorField label="Category chip" value={presentation.categories?.chipBackgroundColor} onChange={color => updatePresentation({categories: {...presentation.categories, chipBackgroundColor: color}})} />
                  <ColorField label="Category border" value={presentation.categories?.chipBorderColor} onChange={color => updatePresentation({categories: {...presentation.categories, chipBorderColor: color}})} />
                  <div className="sm:col-span-2 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-zinc-700">Category icon overrides</span>
                      <button
                        type="button"
                        onClick={() => updatePresentation({categories: {...presentation.categories, iconOverrides: [...(presentation.categories?.iconOverrides ?? []), {key: '', icon: 'pizza-outline'}]}})}
                        className="rounded-lg border border-zinc-200 px-2 py-1 text-xs font-black"
                      >
                        + Add
                      </button>
                    </div>
                    {(presentation.categories?.iconOverrides ?? []).map((override, index) => (
                      <div key={`${index}-${override.key}`} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                        <input value={override.key} onChange={event => { const next = [...(presentation.categories?.iconOverrides ?? [])]; next[index] = {...next[index], key: event.target.value}; updatePresentation({categories: {...presentation.categories, iconOverrides: next}}); }} placeholder="Category or label" className="rounded-xl border border-zinc-200 px-3 py-2 text-sm" />
                        <select
                          value={override.icon}
                          onChange={event => {
                            const next = [...(presentation.categories?.iconOverrides ?? [])];
                            next[index] = {...next[index], icon: event.target.value};
                            updatePresentation({categories: {...presentation.categories, iconOverrides: next}});
                          }}
                          className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"
                        >
                          {Object.keys(PREVIEW_ICON_GLYPHS).map(iconName => (
                            <option key={iconName} value={iconName}>
                              {iconName}
                            </option>
                          ))}
                        </select>
                        <button type="button" onClick={() => { const next = [...(presentation.categories?.iconOverrides ?? [])]; next.splice(index, 1); updatePresentation({categories: {...presentation.categories, iconOverrides: next}}); }} className="rounded-xl border border-red-200 px-3 py-2 text-xs font-black text-red-600">Remove</button>
                      </div>
                    ))}
                    <p className="text-xs text-zinc-500">Select an existing Ionicons name. The selected icon is visual-only and does not change category/navigation behavior.</p>
                  </div>
                </div>
              </details>

              <details className="rounded-2xl border border-zinc-200 p-4">
                <summary className="cursor-pointer text-sm font-black text-zinc-900">Quick Delivery + Takeaway visuals</summary>
                <div className="mt-4 grid gap-6 md:grid-cols-2">
                  {([
                    ['Quick Delivery', 'quickDelivery'],
                    ['Takeaway', 'takeaway'],
                  ] as const).map(([label, key]) => {
                    const value = presentation[key] ?? {};
                    return (
                      <div key={key} className="space-y-3 rounded-2xl bg-zinc-50 p-4">
                        <p className="text-sm font-black text-zinc-900">{label}</p>
                        <ColorField label="Background" value={value.backgroundColor} onChange={color => updatePresentation({[key]: {...value, backgroundColor: color}})} />
                        <ColorField label="Active background" value={value.activeBackgroundColor} onChange={color => updatePresentation({[key]: {...value, activeBackgroundColor: color}})} />
                        <ColorField label="Text" value={value.textColor} onChange={color => updatePresentation({[key]: {...value, textColor: color}})} />
                        <ColorField label="Active text" value={value.activeTextColor} onChange={color => updatePresentation({[key]: {...value, activeTextColor: color}})} />
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="space-y-2"><span className="text-sm font-bold text-zinc-700">Icon</span><select value={value.icon ?? (key === 'quickDelivery' ? 'bicycle-outline' : 'bag-handle-outline')} onChange={event => updatePresentation({[key]: {...value, icon: event.target.value}})} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm">{Object.keys(PREVIEW_ICON_GLYPHS).map(iconName => <option key={iconName} value={iconName}>{iconName}</option>)}</select></label>
                          <NumberField label="Icon size" value={value.iconSize ?? 17} onChange={iconSize => updatePresentation({[key]: {...value, iconSize}})} min={10} max={32} />
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <ColorField label="Icon background" value={value.iconBackgroundColor} onChange={color => updatePresentation({[key]: {...value, iconBackgroundColor: color}})} />
                          <ColorField label="Active icon background" value={value.activeIconBackgroundColor} onChange={color => updatePresentation({[key]: {...value, activeIconBackgroundColor: color}})} />
                        </div>
                        <ColorField label="Active icon" value={value.activeIconColor} onChange={color => updatePresentation({[key]: {...value, activeIconColor: color}})} />
                        <ColorField label="Border" value={value.borderColor} onChange={color => updatePresentation({[key]: {...value, borderColor: color}})} />
                        <NumberField label="Radius" value={value.radius ?? 13} onChange={radius => updatePresentation({[key]: {...value, radius}})} min={0} max={40} />
                        <select value={value.backgroundType ?? 'solid'} onChange={event => updatePresentation({[key]: {...value, backgroundType: event.target.value === 'gradient' ? 'gradient' : 'solid'}})} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="solid">Solid background</option><option value="gradient">Gradient background</option></select>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <ColorField label="Gradient start" value={value.gradientStartColor} onChange={color => updatePresentation({[key]: {...value, gradientStartColor: color}})} />
                          <ColorField label="Gradient end" value={value.gradientEndColor} onChange={color => updatePresentation({[key]: {...value, gradientEndColor: color}})} />
                        </div>
                        <NumberField label="Gradient angle" value={value.gradientAngle ?? 90} onChange={gradientAngle => updatePresentation({[key]: {...value, gradientAngle}})} min={0} max={360} />
                        <div className="grid gap-3 sm:grid-cols-2">
                          <ColorField label="Active gradient start" value={value.activeGradientStartColor} onChange={color => updatePresentation({[key]: {...value, activeGradientStartColor: color}})} />
                          <ColorField label="Active gradient end" value={value.activeGradientEndColor} onChange={color => updatePresentation({[key]: {...value, activeGradientEndColor: color}})} />
                        </div>
                        <NumberField label="Active gradient angle" value={value.activeGradientAngle ?? value.gradientAngle ?? 90} onChange={activeGradientAngle => updatePresentation({[key]: {...value, activeGradientAngle}})} min={0} max={360} />
                        <label className="space-y-2"><span className="text-sm font-bold text-zinc-700">Button text</span><input value={value.buttonText ?? ''} onChange={event => updatePresentation({[key]: {...value, buttonText: event.target.value}})} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" /></label>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <ColorField label="Button background" value={value.buttonBackgroundColor} onChange={color => updatePresentation({[key]: {...value, buttonBackgroundColor: color}})} />
                          <ColorField label="Button text" value={value.buttonTextColor} onChange={color => updatePresentation({[key]: {...value, buttonTextColor: color}})} />
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <ColorField label="Button border" value={value.buttonBorderColor} onChange={color => updatePresentation({[key]: {...value, buttonBorderColor: color}})} />
                          <NumberField label="Button border width" value={value.buttonBorderWidth ?? 1} onChange={buttonBorderWidth => updatePresentation({[key]: {...value, buttonBorderWidth}})} min={0} max={8} />
                        </div>
                        <NumberField label="Button radius" value={value.buttonRadius ?? value.radius ?? 13} onChange={buttonRadius => updatePresentation({[key]: {...value, buttonRadius}})} min={0} max={40} />
                      </div>
                    );
                  })}
                </div>
              </details>
            </div>

            <div className="space-y-4 lg:sticky lg:top-6 lg:self-start">
              <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-black uppercase tracking-[0.18em] text-pink-600">LIVE PREVIEW</p>
                    <p className="text-sm font-semibold text-zinc-600">Phone + tablet portrait representations</p>
                  </div>
                  <span className="rounded-full bg-white px-3 py-1 text-[10px] font-black text-zinc-600">{mediaTypeForPreview ?? 'NO MEDIA'}</span>
                </div>
                <div className="grid gap-5 xl:grid-cols-[320px_1fr]">
                  <PreviewFrame width={320} viewportHeight={760} presentation={presentation} mediaUrl={previewUrl} mediaType={mediaTypeForPreview} />
                  <PreviewFrame width={440} viewportHeight={960} presentation={presentation} mediaUrl={previewUrl} mediaType={mediaTypeForPreview} />
                </div>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-white p-4 text-xs text-zinc-500">
                The preview is deliberately limited to the Home presentation layer: header, categories, hero, text, CTA, Quick Delivery and Takeaway visuals. Business/navigation logic is not preview-configurable.
              </div>
            </div>
          </div>

          <div className="flex gap-3">
            <button type="submit" disabled={saving} className="rounded-2xl bg-[#cf1f68] px-5 py-3 text-sm font-black text-white disabled:opacity-50">
              {saving ? 'Saving...' : 'Save animated hero'}
            </button>
            <button type="button" onClick={closeForm} disabled={saving} className="rounded-2xl border border-zinc-200 px-5 py-3 text-sm font-black text-zinc-700 disabled:opacity-50">
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      <div className="rounded-3xl border border-zinc-200 bg-white shadow-sm">
        <div className="border-b border-zinc-100 px-5 py-4"><h3 className="font-black text-zinc-900">Configured heroes</h3></div>
        {loading ? (
          <div className="px-5 py-8 text-sm text-zinc-500">Loading...</div>
        ) : items.length === 0 ? (
          <div className="px-5 py-8 text-sm text-zinc-500">No animated heroes configured.</div>
        ) : (
          <div className="divide-y divide-zinc-100">
            {items.map(item => (
              <div key={item.id} className="flex flex-col gap-4 px-5 py-5 md:flex-row md:items-center md:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-black text-zinc-900">{item.name}</h4>
                    <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-bold text-zinc-700">{item.mediaType}</span>
                    {item.active ? <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700">LIVE</span> : null}
                  </div>
                  <p className="mt-1 text-xs text-zinc-500">{item.id} · priority {item.priority} · {formatWindow(item)}</p>
                  {item.mediaUrl ? (
                    <a href={item.mediaUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block max-w-full truncate text-xs font-semibold text-pink-600 hover:underline">Open current media</a>
                  ) : null}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => openEdit(item)} className="rounded-xl border border-zinc-200 px-3 py-2 text-xs font-black text-zinc-700">Edit / Replace</button>
                  <button type="button" onClick={() => void remove(item)} disabled={deletingId === item.id} className="rounded-xl border border-red-200 px-3 py-2 text-xs font-black text-red-600 disabled:opacity-50">{deletingId === item.id ? 'Deleting...' : 'Delete'}</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
