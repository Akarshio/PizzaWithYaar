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
  createAnimatedHeroJsonTemplate,
  exportAnimatedHeroJson,
  parseAnimatedHeroJson,
  type AnimatedHeroJsonDocument,
} from '../lib/animatedHeroJson';
import {
  createAnimatedHero,
  createAnimatedHeroUpload,
  deleteAnimatedHero,
  getAnimatedHeroes,
  updateAnimatedHero,
  getAnimatedHeroAreaConfig,
  updateAnimatedHeroAreaConfig,
  type AnimatedHero,
  type AnimatedHeroAction,
  type AnimatedHeroInput,
  type AnimatedHeroFontWeight,
  type AnimatedHeroMediaType,
  type AnimatedHeroPresentation,
  type AnimatedHeroSurfaceConfig,
  type AnimatedHeroSurfaceStateConfig,
  type AnimatedHeroVisualConfig,
  type AnimatedHeroVisualStateConfig,
  type AnimatedHeroCategoryStateConfig,
  type AnimatedHeroVisualStateKey,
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

const DEFAULT_CATEGORY_STATE = {
  iconColor: '#FFFFFF',
  iconOutlineColor: '#FFFFFF',
  labelColor: '#FFFFFF',
  surface: {
    mode: 'glass' as const,
    tintColor: '#FFFFFF',
    opacity: 0.16,
    borderColor: '#FFFFFF',
    borderOpacity: 0.28,
    borderWidth: 1,
    radius: 19,
    shadowColor: '#000000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  unselected: {
    iconColor: '#FFFFFF',
    iconOutlineColor: '#FFFFFF',
    labelColor: '#FFFFFF',
  },
  selected: {
    iconColor: '#FFFFFF',
    iconOutlineColor: '#FFFFFF',
    labelColor: '#FFFFFF',
    surface: {
      mode: 'solid' as const,
      tintColor: '#DE1D83',
      opacity: 1,
      borderColor: '#DE1D83',
      borderOpacity: 1,
      borderWidth: 1,
      radius: 19,
    },
  },
};

const DEFAULT_NO_HERO_CATEGORY_STATE = {
  ...DEFAULT_CATEGORY_STATE,
  iconColor: '#222222',
  iconOutlineColor: '#222222',
  labelColor: '#222222',
  surface: { ...DEFAULT_CATEGORY_STATE.surface, tintColor: '#FFFFFF', opacity: 0.95, borderColor: '#E2E2E2', borderOpacity: 1 },
  unselected: { iconColor: '#222222', iconOutlineColor: '#222222', labelColor: '#222222' },
  selected: { ...DEFAULT_CATEGORY_STATE.selected },
};

const DEFAULT_GLASS_PARENT = {
  mode: 'glass' as const,
  tintColor: '#FFFFFF',
  opacity: 0.16,
  borderColor: '#FFFFFF',
  borderOpacity: 0.28,
  borderWidth: 1,
  radius: 16,
  shadowColor: '#000000',
  shadowOpacity: 0.08,
  shadowRadius: 10,
  blurAmount: 26,
};


const ANIMATION_VISUAL_STATES: Array<{
  key: AnimatedHeroVisualStateKey;
  label: string;
  description: string;
}> = [
  {key: 'lightHero', label: 'Light + Hero', description: 'Light theme while a hero is active'},
  {key: 'darkHero', label: 'Dark + Hero', description: 'Dark theme while a hero is active'},
  {key: 'lightNoHero', label: 'Light + No Hero', description: 'Light theme without an active hero'},
  {key: 'darkNoHero', label: 'Dark + No Hero', description: 'Dark theme without an active hero'},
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
    titleFontWeight: '900',
    subtitleFontWeight: '600',
  },
  heroAction: {type: 'menu'},
  cta: {enabled: false},
  header: {
    cartSurface: structuredClone(DEFAULT_GLASS_PARENT),
    labelColor: '#FFFFFF',
    textColor: '#FFFFFF',
    metaColor: '#E9DEE2',
    iconColor: '#FFFFFF',
    cartBackgroundColor: '#FFFFFF29',
    cartBorderColor: '#FFFFFF61',
    states: {
      lightHero: {cartSurface: structuredClone(DEFAULT_GLASS_PARENT), labelColor: '#FFFFFF', textColor: '#FFFFFF', metaColor: '#E9DEE2', iconColor: '#FFFFFF', cartBackgroundColor: '#FFFFFF29', cartBorderColor: '#FFFFFF61'},
      darkHero: {cartSurface: structuredClone(DEFAULT_GLASS_PARENT), labelColor: '#FFFFFF', textColor: '#FFFFFF', metaColor: '#E9DEE2', iconColor: '#FFFFFF', cartBackgroundColor: '#00000029', cartBorderColor: '#FFFFFF33'},
      lightNoHero: {cartSurface: structuredClone(DEFAULT_GLASS_PARENT), labelColor: '#777777', textColor: '#222222', metaColor: '#777777', iconColor: '#222222', cartBackgroundColor: '#FFFFFF', cartBorderColor: '#E2E2E2'},
      darkNoHero: {cartSurface: structuredClone(DEFAULT_GLASS_PARENT), labelColor: '#BEBEBE', textColor: '#FFFFFF', metaColor: '#9F9F9F', iconColor: '#FFFFFF', cartBackgroundColor: '#FFFFFF12', cartBorderColor: '#FFFFFF20'},
    },
  },
  categories: {
    labelColor: '#FFFFFF',
    iconColor: '#FFFFFF',
      chipBackgroundColor: '#FFFFFF16',
    chipBorderColor: '#FFFFFF26',
    states: {
      lightHero: DEFAULT_CATEGORY_STATE,
      darkHero: DEFAULT_CATEGORY_STATE,
      lightNoHero: DEFAULT_NO_HERO_CATEGORY_STATE,
      darkNoHero: {
        ...DEFAULT_NO_HERO_CATEGORY_STATE,
        iconColor: '#FFFFFF', iconOutlineColor: '#FFFFFF', labelColor: '#FFFFFF',
        surface: {...DEFAULT_NO_HERO_CATEGORY_STATE.surface, tintColor: '#000000', opacity: 0.28, borderColor: '#FFFFFF', borderOpacity: 0.14},
        unselected: {iconColor: '#FFFFFF', iconOutlineColor: '#FFFFFF', labelColor: '#FFFFFF'},
      },
    },
  },
  quickTakeawayParent: {
    ...DEFAULT_GLASS_PARENT,
    states: Object.fromEntries(ANIMATION_VISUAL_STATES.map(({key}) => [key, structuredClone(DEFAULT_GLASS_PARENT)])) as Partial<Record<AnimatedHeroVisualStateKey, AnimatedHeroSurfaceStateConfig>>,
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
    borderColor: '#E2E2E2',
    activeBorderColor: '#DE1D83',
    radius: 13,
    states: Object.fromEntries(ANIMATION_VISUAL_STATES.map(({key}) => [key, {
      backgroundColor: '#F5F5F5',
      activeBackgroundColor: '#DE1D83',
      textColor: '#222222',
      activeTextColor: '#FFFFFF',
      iconColor: '#222222',
      activeIconColor: '#FFFFFF',
      iconBackgroundColor: '#FFFFFF',
      activeIconBackgroundColor: '#FFFFFF',
      icon: 'bicycle-outline',
        borderColor: '#E2E2E2',
      activeBorderColor: '#DE1D83',
      radius: 13,
    }])) as Partial<Record<AnimatedHeroVisualStateKey, AnimatedHeroVisualStateConfig>>,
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
    borderColor: '#E2E2E2',
    activeBorderColor: '#DE1D83',
    radius: 13,
    states: Object.fromEntries(ANIMATION_VISUAL_STATES.map(({key}) => [key, {
      backgroundColor: '#F5F5F5',
      activeBackgroundColor: '#DE1D83',
      textColor: '#222222',
      activeTextColor: '#FFFFFF',
      iconColor: '#222222',
      activeIconColor: '#FFFFFF',
      iconBackgroundColor: '#FFFFFF',
      activeIconBackgroundColor: '#FFFFFF',
      icon: 'bag-handle-outline',
        borderColor: '#E2E2E2',
      activeBorderColor: '#DE1D83',
      radius: 13,
    }])) as Partial<Record<AnimatedHeroVisualStateKey, AnimatedHeroVisualStateConfig>>,
  },
};

const DEFAULT_AREA_PRESENTATION: AnimatedHeroPresentation = {
  background: structuredClone(DEFAULT_PRESENTATION.background),
  header: structuredClone(DEFAULT_PRESENTATION.header),
  categories: structuredClone(DEFAULT_PRESENTATION.categories),
  quickTakeawayParent: structuredClone(DEFAULT_PRESENTATION.quickTakeawayParent),
  quickDelivery: structuredClone(DEFAULT_PRESENTATION.quickDelivery),
  takeaway: structuredClone(DEFAULT_PRESENTATION.takeaway),
  cta: {enabled: false},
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


function mergeSurface(
  current: AnimatedHeroSurfaceConfig | undefined,
  patch: Partial<AnimatedHeroSurfaceConfig>,
): AnimatedHeroSurfaceConfig {
  return {...(current ?? {}), ...patch};
}

function PreviewSurface({
  config,
  children,
  className = '',
  style,
}: {
  config?: AnimatedHeroSurfaceConfig;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  const mode = config?.mode ?? 'glass';
  const tint = normalizeHex(config?.tintColor, '#FFFFFF');
  const opacity = Math.max(0, Math.min(1, config?.opacity ?? (mode === 'glass' ? 0.16 : mode === 'transparent' ? 0 : 1)));
  const borderOpacity = Math.max(0, Math.min(1, config?.borderOpacity ?? (mode === 'glass' ? 0.28 : 1)));
  const border = normalizeHex(config?.borderColor, '#FFFFFF');
  const backgroundColor = `${tint}${Math.round(opacity * 255).toString(16).padStart(2, '0')}`;
  const borderColor = `${border}${Math.round(borderOpacity * 255).toString(16).padStart(2, '0')}`;
  const start = normalizeHex(config?.gradientStartColor, tint);
  const end = normalizeHex(config?.gradientEndColor, start);
  const gradientAngle = toCssGradientAngle(config?.gradientAngle ?? 90);
  const background = mode === 'gradient'
    ? `linear-gradient(${gradientAngle}deg, ${start}${Math.round(opacity * 255).toString(16).padStart(2, '0')}, ${end}${Math.round(opacity * 255).toString(16).padStart(2, '0')})`
    : mode === 'transparent'
      ? 'transparent'
      : backgroundColor;
  const glassStyle: React.CSSProperties = mode === 'glass'
    ? {
        backgroundColor: backgroundColor,
        backdropFilter: `blur(${Math.max(0, Math.min(100, config?.blurAmount ?? 26))}px) saturate(160%)`,
        WebkitBackdropFilter: `blur(${Math.max(0, Math.min(100, config?.blurAmount ?? 26))}px) saturate(160%)`,
      }
    : {};

  return (
    <div
      className={className}
      style={{
        position: 'relative',
        overflow: 'hidden',
        background,
        border: `${config?.borderWidth ?? (mode === 'glass' ? 1 : 0)}px solid ${borderColor}`,
        borderRadius: config?.radius ?? 16,
        boxShadow:
          (config?.shadowOpacity ?? 0) > 0
            ? `0 8px ${config?.shadowRadius ?? 10}px rgba(0,0,0,${config?.shadowOpacity ?? 0})`
            : undefined,
        ...glassStyle,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function SurfaceEditor({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: AnimatedHeroSurfaceConfig;
  onChange: (next: AnimatedHeroSurfaceConfig) => void;
}) {
  const surface = value ?? DEFAULT_GLASS_PARENT;
  const patch = (next: Partial<AnimatedHeroSurfaceConfig>) => onChange(mergeSurface(surface, next));
  return (
    <div className="space-y-4 rounded-2xl border border-zinc-200 bg-zinc-50 p-4">
      <div>
        <p className="text-sm font-black text-zinc-900">{label}</p>
        <p className="mt-1 text-xs text-zinc-500">Visual surface only; no business logic changes.</p>
      </div>
      <select
        value={surface.mode ?? 'glass'}
        onChange={event => patch({mode: event.target.value as AnimatedHeroSurfaceConfig['mode']})}
        className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm"
      >
        <option value="glass">Glass</option>
        <option value="transparent">Transparent</option>
        <option value="solid">Solid</option>
        <option value="gradient">Gradient</option>
      </select>
      <div className="grid gap-4 sm:grid-cols-2">
        <ColorField label="Tint / fill" value={surface.tintColor} onChange={tintColor => patch({tintColor})} />
        <NumberField label="Opacity" value={surface.opacity ?? 0.16} onChange={opacity => patch({opacity})} min={0} max={1} step={0.01} />
        {surface.mode === 'glass' ? <NumberField label="Blur amount" value={surface.blurAmount ?? 26} onChange={blurAmount => patch({blurAmount})} min={0} max={100} /> : null}
        <ColorField label="Border" value={surface.borderColor} onChange={borderColor => patch({borderColor})} />
        <NumberField label="Border opacity" value={surface.borderOpacity ?? 0.28} onChange={borderOpacity => patch({borderOpacity})} min={0} max={1} step={0.01} />
        <NumberField label="Border width" value={surface.borderWidth ?? 1} onChange={borderWidth => patch({borderWidth})} min={0} max={8} />
        <NumberField label="Radius" value={surface.radius ?? 16} onChange={radius => patch({radius})} min={0} max={40} />
        <ColorField label="Shadow" value={surface.shadowColor} onChange={shadowColor => patch({shadowColor})} />
        <NumberField label="Shadow opacity" value={surface.shadowOpacity ?? 0} onChange={shadowOpacity => patch({shadowOpacity})} min={0} max={1} step={0.01} />
        <NumberField label="Shadow radius" value={surface.shadowRadius ?? 10} onChange={shadowRadius => patch({shadowRadius})} min={0} max={32} />
      </div>
      {surface.mode === 'gradient' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <ColorField label="Gradient start" value={surface.gradientStartColor} onChange={gradientStartColor => patch({gradientStartColor})} />
          <ColorField label="Gradient end" value={surface.gradientEndColor} onChange={gradientEndColor => patch({gradientEndColor})} />
          <NumberField label="Gradient angle" value={surface.gradientAngle ?? 90} onChange={gradientAngle => patch({gradientAngle})} min={0} max={360} />
        </div>
      ) : null}
    </div>
  );
}

function CategoryStateEditor({
  state,
  onChange,
}: {
  state: AnimatedHeroCategoryStateConfig;
  onChange: (next: AnimatedHeroCategoryStateConfig) => void;
}) {
  const patch = (next: Partial<AnimatedHeroCategoryStateConfig>) => onChange({...state, ...next});
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <ColorField label="Default icon" value={state.iconColor} onChange={iconColor => patch({iconColor})} />
        <ColorField label="Icon outline" value={state.iconOutlineColor} onChange={iconOutlineColor => patch({iconOutlineColor})} />
        <ColorField label="Label" value={state.labelColor} onChange={labelColor => patch({labelColor})} />
      </div>
      <SurfaceEditor label="Category surface" value={state.surface} onChange={surface => patch({surface})} />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-zinc-200 bg-white p-4">
          <p className="mb-3 text-sm font-black text-zinc-900">Unselected state</p>
          <div className="grid gap-3">
            <ColorField label="Icon" value={state.unselected?.iconColor} onChange={iconColor => patch({unselected: {...state.unselected, iconColor}})} />
            <ColorField label="Outline" value={state.unselected?.iconOutlineColor} onChange={iconOutlineColor => patch({unselected: {...state.unselected, iconOutlineColor}})} />
            <ColorField label="Label" value={state.unselected?.labelColor} onChange={labelColor => patch({unselected: {...state.unselected, labelColor}})} />
            <SurfaceEditor label="Unselected surface" value={state.unselected?.surface} onChange={surface => patch({unselected: {...state.unselected, surface}})} />
          </div>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-white p-4">
          <p className="mb-3 text-sm font-black text-zinc-900">Selected / active state</p>
          <div className="grid gap-3">
            <ColorField label="Icon" value={state.selected?.iconColor} onChange={iconColor => patch({selected: {...state.selected, iconColor}})} />
            <ColorField label="Outline" value={state.selected?.iconOutlineColor} onChange={iconOutlineColor => patch({selected: {...state.selected, iconOutlineColor}})} />
            <ColorField label="Label" value={state.selected?.labelColor} onChange={labelColor => patch({selected: {...state.selected, labelColor}})} />
            <SurfaceEditor label="Selected surface" value={state.selected?.surface} onChange={surface => patch({selected: {...state.selected, surface}})} />
          </div>
        </div>
      </div>
      <div className="rounded-2xl border border-zinc-200 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-sm font-black text-zinc-900">Icon overrides</p>
          <button
            type="button"
            onClick={() => patch({iconOverrides: [...(state.iconOverrides ?? []), {key: '', icon: 'pizza-outline'}]})}
            className="rounded-lg border border-zinc-200 px-2 py-1 text-xs font-black"
          >+ Add</button>
        </div>
        <div className="space-y-2">
          {(state.iconOverrides ?? []).map((override, index) => (
            <div key={`${index}-${override.key}`} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input
                value={override.key}
                onChange={event => {
                  const next = [...(state.iconOverrides ?? [])];
                  next[index] = {...next[index], key: event.target.value};
                  patch({iconOverrides: next});
                }}
                placeholder="Category or label"
                className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"
              />
              <select
                value={override.icon}
                onChange={event => {
                  const next = [...(state.iconOverrides ?? [])];
                  next[index] = {...next[index], icon: event.target.value};
                  patch({iconOverrides: next});
                }}
                className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"
              >
                {Object.keys(PREVIEW_ICON_GLYPHS).map(iconName => <option key={iconName} value={iconName}>{iconName}</option>)}
              </select>
              <button
                type="button"
                onClick={() => patch({iconOverrides: (state.iconOverrides ?? []).filter((_, itemIndex) => itemIndex !== index)})}
                className="rounded-xl border border-red-200 px-3 py-2 text-xs font-black text-red-600"
              >Remove</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function VisualStateEditor({
  label,
  value,
  onChange,
}: {
  label: string;
  value: AnimatedHeroVisualStateConfig;
  onChange: (next: AnimatedHeroVisualStateConfig) => void;
}) {
  const patch = (next: Partial<AnimatedHeroVisualStateConfig>) => onChange({...value, ...next});
  return (
    <div className="space-y-4 rounded-2xl border border-zinc-200 bg-zinc-50 p-4">
      <div>
        <p className="text-sm font-black text-zinc-900">{label}</p>
        <p className="mt-1 text-xs text-zinc-500">State-specific visual controls only. Business logic remains unchanged.</p>
      </div>
      <SurfaceEditor
        label="Child surface"
        value={value.surface}
        onChange={surface => patch({surface})}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <ColorField label="Background" value={value.backgroundColor} onChange={backgroundColor => patch({backgroundColor})} />
        <ColorField label="Active background" value={value.activeBackgroundColor} onChange={activeBackgroundColor => patch({activeBackgroundColor})} />
        <ColorField label="Text" value={value.textColor} onChange={textColor => patch({textColor})} />
        <ColorField label="Active text" value={value.activeTextColor} onChange={activeTextColor => patch({activeTextColor})} />
        <ColorField label="Icon" value={value.iconColor} onChange={iconColor => patch({iconColor})} />
        <ColorField label="Active icon" value={value.activeIconColor} onChange={activeIconColor => patch({activeIconColor})} />
        <ColorField label="Icon background" value={value.iconBackgroundColor} onChange={iconBackgroundColor => patch({iconBackgroundColor})} />
        <ColorField label="Active icon background" value={value.activeIconBackgroundColor} onChange={activeIconBackgroundColor => patch({activeIconBackgroundColor})} />
        <ColorField label="Border" value={value.borderColor} onChange={borderColor => patch({borderColor})} />
        <ColorField label="Active border" value={value.activeBorderColor} onChange={activeBorderColor => patch({activeBorderColor})} />
        <NumberField label="Radius" value={value.radius ?? 13} onChange={radius => patch({radius})} min={0} max={40} />
      </div>
      <select
        value={value.backgroundType ?? 'solid'}
        onChange={event => patch({backgroundType: event.target.value === 'gradient' ? 'gradient' : 'solid'})}
        className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm"
      >
        <option value="solid">Solid background</option>
        <option value="gradient">Gradient background</option>
      </select>
      {value.backgroundType === 'gradient' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <ColorField label="Gradient start" value={value.gradientStartColor} onChange={gradientStartColor => patch({gradientStartColor})} />
          <ColorField label="Gradient end" value={value.gradientEndColor} onChange={gradientEndColor => patch({gradientEndColor})} />
          <NumberField label="Gradient angle" value={value.gradientAngle ?? 90} onChange={gradientAngle => patch({gradientAngle})} min={0} max={360} />
          <ColorField label="Active gradient start" value={value.activeGradientStartColor} onChange={activeGradientStartColor => patch({activeGradientStartColor})} />
          <ColorField label="Active gradient end" value={value.activeGradientEndColor} onChange={activeGradientEndColor => patch({activeGradientEndColor})} />
          <NumberField label="Active gradient angle" value={value.activeGradientAngle ?? value.gradientAngle ?? 90} onChange={activeGradientAngle => patch({activeGradientAngle})} min={0} max={360} />
        </div>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-2"><span className="text-sm font-bold text-zinc-700">Button text</span><input value={value.buttonText ?? ''} onChange={event => patch({buttonText: event.target.value})} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" /></label>
        <ColorField label="Button background" value={value.buttonBackgroundColor} onChange={buttonBackgroundColor => patch({buttonBackgroundColor})} />
        <ColorField label="Button text color" value={value.buttonTextColor} onChange={buttonTextColor => patch({buttonTextColor})} />
        <ColorField label="Button border" value={value.buttonBorderColor} onChange={buttonBorderColor => patch({buttonBorderColor})} />
        <NumberField label="Button border width" value={value.buttonBorderWidth ?? 1} onChange={buttonBorderWidth => patch({buttonBorderWidth})} min={0} max={8} />
        <NumberField label="Button radius" value={value.buttonRadius ?? value.radius ?? 13} onChange={buttonRadius => patch({buttonRadius})} min={0} max={40} />
      </div>
      <label className="space-y-2 block">
        <span className="text-sm font-bold text-zinc-700">Icon</span>
        <select value={value.icon ?? ''} onChange={event => patch({icon: event.target.value || undefined})} className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm">
          {Object.keys(PREVIEW_ICON_GLYPHS).map(iconName => <option key={iconName} value={iconName}>{iconName}</option>)}
        </select>
      </label>
    </div>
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

function resolveCategoryStateConfig(
  config: AnimatedHeroPresentation['categories'],
  stateKey: AnimatedHeroVisualStateKey,
): AnimatedHeroCategoryStateConfig | undefined {
  const state = config?.states?.[stateKey];
  if (state) return state;
  if (!config) return undefined;
  return {
    iconColor: config.iconColor,
    iconOverrides: config.iconOverrides,
    chipBackgroundColor: config.chipBackgroundColor,
    chipBorderColor: config.chipBorderColor,
  };
}

function PreviewFrame({
  width,
  viewportHeight,
  presentation,
  mediaUrl,
  mediaType,
  stateKey,
  heroPresent,
}: {
  width: number;
  viewportHeight: number;
  presentation: AnimatedHeroPresentation;
  mediaUrl: string;
  mediaType: AnimatedHeroMediaType | null;
  stateKey: AnimatedHeroVisualStateKey;
  heroPresent: boolean;
}) {
  const background = presentation.background;
  const isGradient = background?.type === 'gradient';
  const heroBackground = isGradient
    ? `linear-gradient(${toCssGradientAngle(background?.angle ?? 90)}deg, ${normalizeHex(background?.startColor ?? background?.color ?? '#241215')}, ${normalizeHex(background?.endColor ?? background?.color ?? '#4B1E2B')})`
    : normalizeHex(background?.color ?? '#241215');
  const text = heroPresent ? presentation.text : undefined;
  const categoryConfig = resolveCategoryStateConfig(
    presentation.categories,
    stateKey,
  );
  const categoryItemState = categoryConfig?.unselected ?? categoryConfig;
  const headerConfig = presentation.header?.states?.[stateKey] ?? presentation.header;
  const delivery = presentation.quickDelivery?.states?.[stateKey] ?? presentation.quickDelivery;
  const takeaway = presentation.takeaway?.states?.[stateKey] ?? presentation.takeaway;
  const parent = presentation.quickTakeawayParent?.states?.[stateKey] ?? presentation.quickTakeawayParent;
  const heroHeight = previewHeroHeight(viewportHeight, 24, 0);

  return (
    <div
      className="overflow-hidden rounded-[28px] border border-zinc-200 shadow-sm"
      style={{width, maxWidth: '100%'}}
    >
      <div style={{background: heroBackground, minHeight: heroPresent ? heroHeight + 190 : 220}}>
        <div className="flex items-center justify-between px-4 py-3">
          <div>
            <div className="text-[9px] font-black" style={{color: headerConfig?.labelColor ?? '#555'}}>DELIVERY</div>
            <div className="text-xs font-black" style={{color: headerConfig?.textColor ?? '#222'}}>Chandmari Chowk</div>
            <div className="mt-0.5 text-[9px] font-semibold" style={{color: headerConfig?.metaColor ?? '#777'}}>20 min · 1.5 km away</div>
          </div>
          <div
            className="rounded-xl border px-3 py-2 text-[10px] font-black"
            style={{
              backgroundColor: headerConfig?.cartBackgroundColor ?? '#F4F4F4',
              borderColor: headerConfig?.cartBorderColor ?? '#E3E3E3',
              color: headerConfig?.iconColor ?? '#222',
            }}
          >CART</div>
        </div>

        <div className="px-3 pb-2">
          <PreviewSurface config={parent}>
            <div className="grid grid-cols-2 gap-2 p-1.5">
              {[['Quick Delivery', delivery, true], ['Take Away', takeaway, false]].map(([label, config, active]) => (
                <div
                  key={String(label)}
                  className="flex items-center justify-center gap-2 rounded-2xl border px-3 py-3 text-[10px] font-black"
                  style={{
                    background: cssVisualBackground(config as AnimatedHeroPresentation['quickDelivery'], Boolean(active)),
                    borderColor: (config as AnimatedHeroPresentation['quickDelivery'])?.buttonBorderColor ?? (config as AnimatedHeroPresentation['quickDelivery'])?.borderColor ?? '#E2E2E2',
                    borderWidth: (config as AnimatedHeroPresentation['quickDelivery'])?.buttonBorderWidth ?? 1,
                    color: (config as AnimatedHeroPresentation['quickDelivery'])?.buttonTextColor ?? (config as AnimatedHeroPresentation['quickDelivery'])?.textColor ?? '#222222',
                    borderRadius: (config as AnimatedHeroPresentation['quickDelivery'])?.buttonRadius ?? (config as AnimatedHeroPresentation['quickDelivery'])?.radius ?? 13,
                  }}
                >
                  <PreviewIcon
                    name={(config as AnimatedHeroPresentation['quickDelivery'])?.icon ?? (active ? 'bicycle-outline' : 'bag-handle-outline')}
                    color={(config as AnimatedHeroPresentation['quickDelivery'])?.buttonTextColor ?? (config as AnimatedHeroPresentation['quickDelivery'])?.textColor ?? '#222222'}
                    size={17}
                  />
                  {String(label)}
                </div>
              ))}
            </div>
          </PreviewSurface>
        </div>

        <div className="flex gap-2 overflow-hidden px-3 py-3">
          {[
            {category: 'Pizza', name: 'Pizza'},
            {category: 'Momos', name: 'Momos'},
            {category: 'Pasta', name: 'Pasta'},
            {category: 'Drinks', name: 'Drinks'},
          ].map((item, index) => (
            <div key={item.name} className="flex min-w-0 flex-1 justify-center">
              <PreviewSurface config={categoryItemState?.surface} className="flex min-h-[55px] w-full max-w-[78px] flex-col items-center justify-center gap-0.5 px-1 py-1">
                <div className="flex h-[42px] w-[58px] items-center justify-center">
                  <PreviewIcon
                    name={getPreviewIconName(
                      item.category,
                      item.name,
                      ['pizza-outline', 'restaurant-outline', 'cafe-outline', 'ice-cream-outline'][index],
                      categoryConfig?.iconOverrides,
                    )}
                    color={categoryItemState?.iconColor ?? '#FFFFFF'}
                    size={24}
                  />
                </div>
                <span className="max-w-full truncate text-[9px] font-black" style={{color: categoryItemState?.labelColor ?? '#FFFFFF'}}>{item.name}</span>
              </PreviewSurface>
            </div>
          ))}
        </div>

        <div
          className="relative overflow-hidden px-0"
          style={{
            height: heroPresent ? heroHeight : 96,
            borderWidth: background?.borderWidth ?? 0,
            borderStyle: 'solid',
            borderColor: normalizeHex(background?.borderColor ?? 'transparent', 'transparent'),
            borderRadius: background?.radius ?? 0,
          }}
        >
          {heroPresent && mediaUrl ? <PreviewMedia url={mediaUrl} mediaType={mediaType} /> : (
            <div className="flex h-full items-center justify-center px-4 text-xs font-black" style={{color: headerConfig?.metaColor ?? '#777'}}>
              No active hero — testing Light/Dark no-hero state
            </div>
          )}
          {text ? (
            <div className={`pointer-events-none absolute inset-0 flex flex-col justify-center px-4 ${text.alignment === 'center' ? 'items-center text-center' : text.alignment === 'right' ? 'items-end text-right' : 'items-start text-left'}`}>
              {text.eyebrow ? <div style={{color: normalizeHex(text.eyebrowColor ?? text.titleColor ?? text.color ?? '#FFFFFF'), fontSize: 10, fontWeight: text.eyebrowFontWeight ?? 900, fontFamily: text.fontFamily || undefined}}>{text.eyebrow}</div> : null}
              {text.title ? <div style={{color: normalizeHex(text.titleColor ?? text.color ?? '#FFFFFF'), fontSize: 28, fontWeight: text.titleFontWeight ?? 900, fontFamily: text.fontFamily || undefined}}>{text.title}</div> : null}
              {text.subtitle ? <div className="mt-1 max-w-[90%] text-[10px] font-semibold" style={{color: normalizeHex(text.subtitleColor ?? text.color ?? '#FFFFFF'), fontSize: 12, fontWeight: text.subtitleFontWeight ?? 600, fontFamily: text.fontFamily || undefined}}>{text.subtitle}</div> : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ensureAreaStateDefaults(value: AnimatedHeroPresentation): AnimatedHeroPresentation {
  const parentBase: AnimatedHeroSurfaceConfig = value.quickTakeawayParent ?? DEFAULT_PRESENTATION.quickTakeawayParent ?? {};
  const parentDefaults = DEFAULT_PRESENTATION.quickTakeawayParent?.states ?? {};
  const deliveryBase: AnimatedHeroVisualConfig = value.quickDelivery ?? DEFAULT_PRESENTATION.quickDelivery ?? {};
  const deliveryDefaults = DEFAULT_PRESENTATION.quickDelivery?.states ?? {};
  const takeawayBase: AnimatedHeroVisualConfig = value.takeaway ?? DEFAULT_PRESENTATION.takeaway ?? {};
  const takeawayDefaults = DEFAULT_PRESENTATION.takeaway?.states ?? {};

  return {
    ...value,
    quickTakeawayParent: {
      ...parentBase,
      states: {
        ...parentDefaults,
        ...(parentBase.states ?? {}),
      },
    },
    quickDelivery: {
      ...deliveryBase,
      states: {
        ...deliveryDefaults,
        ...(deliveryBase.states ?? {}),
      },
    },
    takeaway: {
      ...takeawayBase,
      states: {
        ...takeawayDefaults,
        ...(takeawayBase.states ?? {}),
      },
    },
    cta: {enabled: false},
  };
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
  const [areaPresentation, setAreaPresentation] = useState<AnimatedHeroPresentation>(
    structuredClone(DEFAULT_AREA_PRESENTATION),
  );
  const [areaSaving, setAreaSaving] = useState(false);
  const [previewStateKey, setPreviewStateKey] = useState<AnimatedHeroVisualStateKey>('lightHero');

  const [jsonDraft, setJsonDraft] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [jsonImporting, setJsonImporting] = useState(false);
  const [jsonDirty, setJsonDirty] = useState(false);
  const [jsonMediaType, setJsonMediaType] = useState<AnimatedHeroMediaType | null>(null);
  const jsonFileRef = useRef<HTMLInputElement | null>(null);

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

    const [heroesResult, areaResult] = await Promise.allSettled([
      getAnimatedHeroes(),
      getAnimatedHeroAreaConfig(),
    ]);

    if (requestId !== loadRequestRef.current) return;

    if (heroesResult.status === 'fulfilled') {
      setItems(Array.isArray(heroesResult.value) ? heroesResult.value : []);
    } else {
      setError(
        heroesResult.reason instanceof Error
          ? heroesResult.reason.message
          : 'Failed to load animated heroes',
      );
    }

    if (areaResult.status === 'fulfilled') {
      setAreaPresentation(current => ensureAreaStateDefaults({
        ...structuredClone(DEFAULT_AREA_PRESENTATION),
        ...(areaResult.value ?? {}),
      }));
    } else {
      console.warn('[PWY_ADMIN_HERO] Failed to load animation-area appearance config', areaResult.reason);
    }

    setLoading(false);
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

  const getAreaPresentationForJson = (source: AnimatedHeroPresentation): AnimatedHeroPresentation => ({
    background: source.background,
    header: source.header,
    categories: source.categories,
    quickTakeawayParent: source.quickTakeawayParent,
    quickDelivery: source.quickDelivery,
    takeaway: source.takeaway,
    cta: {enabled: false},
  });

  const getCompletePresentationForJson = (): AnimatedHeroPresentation => ({
    ...getAreaPresentationForJson(areaPresentation),
    ...presentation,
    background: areaPresentation.background ?? presentation.background,
    header: areaPresentation.header ?? presentation.header,
    categories: areaPresentation.categories ?? presentation.categories,
    quickTakeawayParent: areaPresentation.quickTakeawayParent ?? presentation.quickTakeawayParent,
    quickDelivery: areaPresentation.quickDelivery ?? presentation.quickDelivery,
    takeaway: areaPresentation.takeaway ?? presentation.takeaway,
    cta: {enabled: false},
    heroAction: presentation.heroAction ?? areaPresentation.heroAction,
    text: presentation.text ?? areaPresentation.text,
  });

  const getCurrentHeroJsonDocument = (): AnimatedHeroJsonDocument => {
    const mediaType =
      jsonMediaType ??
      (mediaFile ? inferMediaType(mediaFile) : editing?.mediaType ?? null);

    if (!form.id?.trim()) throw new Error('Hero ID is required for complete JSON export');
    if (!form.name?.trim()) throw new Error('Hero name is required for complete JSON export');
    if (!mediaType) {
      throw new Error('Media type is required. Upload/select hero media or import a JSON document with mediaType.');
    }

    const start = form.startsAt ? new Date(form.startsAt) : null;
    const end = form.endsAt ? new Date(form.endsAt) : null;
    if (start && !Number.isFinite(start.getTime())) throw new Error('Starts must be a valid date');
    if (end && !Number.isFinite(end.getTime())) throw new Error('Ends must be a valid date');

    return {
      heroId: form.id.trim(),
      name: form.name.trim(),
      enabled: form.enabled !== false,
      start: start ? start.toISOString() : null,
      end: end ? end.toISOString() : null,
      priority: Number(form.priority ?? 0),
      mediaType,
      presentation: getCompletePresentationForJson(),
    };
  };

  const applyImportedJson = (text: string) => {
    const next = parseAnimatedHeroJson(text);

    // An edit form owns its ID. Never silently apply an imported document to a
    // different hero because the ID input is intentionally locked while editing.
    if (editing && next.heroId !== editing.id) {
      throw new Error(
        `Imported heroId "${next.heroId}" does not match the hero currently being edited ("${editing.id}").`,
      );
    }

    const nextArea = getAreaPresentationForJson({
      ...structuredClone(DEFAULT_AREA_PRESENTATION),
      ...next.presentation,
    });

    // All state changes happen only after the full document has validated, so
    // invalid JSON cannot partially overwrite the current form/config.
    setAreaPresentation(current => ensureAreaStateDefaults({
      ...current,
      ...nextArea,
      cta: {enabled: false},
    }));
    setForm({
      id: next.heroId,
      name: next.name,
      enabled: next.enabled,
      startsAt: toLocalInput(next.start ?? undefined),
      endsAt: toLocalInput(next.end ?? undefined),
      priority: next.priority,
      presentation: {
        ...DEFAULT_PRESENTATION,
        ...next.presentation,
        cta: {enabled: false},
      },
    });
    setJsonMediaType(next.mediaType);
    setJsonDraft(exportAnimatedHeroJson(next));
    setJsonError(null);
    setJsonDirty(true);
  };

  const importJsonText = () => {
    try {
      setJsonImporting(true);
      applyImportedJson(jsonDraft);
      setNotice('Complete hero JSON validated and applied. Metadata, media type and presentation are now populated. Save after selecting the matching media file.');
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : 'Invalid hero JSON');
    } finally {
      setJsonImporting(false);
    }
  };

  const exportJson = () => {
    try {
      const json = exportAnimatedHeroJson(getCurrentHeroJsonDocument());
      setJsonDraft(json);
      setJsonError(null);
      const blob = new Blob([json], {type: 'application/json'});
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'pwy-animation-hero-config.json';
      anchor.click();
      URL.revokeObjectURL(url);
      setNotice('Complete hero JSON exported. Media binary remains separate.');
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : 'Failed to export hero JSON');
    }
  };

  const onJsonFileSelected = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      applyImportedJson(text);
      setNotice(`${file.name} validated and applied. Metadata, media type and presentation are populated.`);
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : 'Invalid hero JSON');
    } finally {
      if (jsonFileRef.current) jsonFileRef.current.value = '';
    }
  };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setMediaFile(null);
    setError(null);
    setNotice(null);
    setJsonDraft(createAnimatedHeroJsonTemplate());
    setJsonError(null);
    setJsonDirty(false);
    setJsonMediaType(null);
    setShowForm(true);
  };

  const openEdit = (item: AnimatedHero) => {
    setEditing(item);
    const presentationValue = item.presentation
      ? {...DEFAULT_PRESENTATION, ...item.presentation}
      : DEFAULT_PRESENTATION;
    setForm({
      id: item.id,
      name: item.name,
      enabled: item.enabled,
      startsAt: toLocalInput(item.startsAt),
      endsAt: toLocalInput(item.endsAt),
      priority: Number(item.priority ?? 0),
      presentation: presentationValue,
    });
    setMediaFile(null);
    setError(null);
    setNotice(null);
    setJsonMediaType(null);
    setJsonDraft(
      exportAnimatedHeroJson({
        heroId: item.id,
        name: item.name,
        enabled: item.enabled,
        start: item.startsAt ?? null,
        end: item.endsAt ?? null,
        priority: Number(item.priority ?? 0),
        mediaType: item.mediaType,
        presentation: {
          ...getAreaPresentationForJson({
            ...structuredClone(DEFAULT_PRESENTATION),
            ...areaPresentation,
            ...presentationValue,
            ...item.presentation,
            cta: {enabled: false},
          }),
          text: presentationValue.text,
          heroAction: presentationValue.heroAction,
          cta: {enabled: false},
        },
      }),
    );
    setJsonError(null);
    setJsonDirty(false);
    setShowForm(true);
  };

  const closeForm = () => {
    if (saving) return;
    setShowForm(false);
    setEditing(null);
    setMediaFile(null);
    setForm(emptyForm());
    setJsonDraft('');
    setJsonError(null);
    setJsonDirty(false);
    setJsonMediaType(null);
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

  const saveCombinedJsonPresentation = async () => {
    const previousArea = structuredClone(areaPresentation);
    const areaPayload = getAreaPresentationForJson({
      ...areaPresentation,
      ...presentation,
      cta: {enabled: false},
    });

    const savedArea = await updateAnimatedHeroAreaConfig(areaPayload);
    setAreaPresentation(current => ensureAreaStateDefaults({
      ...current,
      ...savedArea,
      cta: {enabled: false},
    }));

    return {
      previousArea,
      rollback: async () => {
        await updateAnimatedHeroAreaConfig(
          getAreaPresentationForJson(previousArea),
        );
        setAreaPresentation(previousArea);
      },
    };
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();

    let combinedJsonSave: Awaited<ReturnType<typeof saveCombinedJsonPresentation>> | null = null;

    try {
      setSaving(true);
      setError(null);
      setNotice(null);

      if (!form.id?.trim()) throw new Error('Hero ID is required');
      if (!form.name?.trim()) throw new Error('Hero name is required');

      const importedMediaType = jsonMediaType;
      const mediaType = mediaFile
        ? inferMediaType(mediaFile)
        : editing?.mediaType ?? null;

      // A complete imported JSON document owns the declared media type. The
      // binary is still uploaded separately, but it must match the JSON.
      if (jsonDirty) {
        if (!importedMediaType) {
          throw new Error('Imported JSON must declare mediaType');
        }
        if (!editing && !mediaFile) {
          throw new Error(`Complete JSON declares mediaType "${importedMediaType}". Select the matching hero media before saving.`);
        }
        if (editing && !mediaFile && importedMediaType !== editing.mediaType) {
          throw new Error(
            `Imported mediaType "${importedMediaType}" differs from the existing hero mediaType "${editing.mediaType}". Select a new matching media file.`,
          );
        }
        if (mediaFile && mediaType !== importedMediaType) {
          throw new Error(
            `Selected media is "${mediaType}" but imported JSON declares "${importedMediaType}". Select matching media.`,
          );
        }
        combinedJsonSave = await saveCombinedJsonPresentation();
      }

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
        presentation: {
          ...(form.presentation ?? {}),
          cta: {...(form.presentation?.cta ?? {}), enabled: false},
        },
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
      setJsonDirty(false);
    } catch (e) {
      let message = e instanceof Error ? e.message : 'Failed to save animated hero';
      if (combinedJsonSave) {
        try {
          await combinedJsonSave.rollback();
        } catch (rollbackError) {
          const rollbackMessage = rollbackError instanceof Error ? rollbackError.message : 'unknown rollback error';
          message = `${message}. Animation Area rollback also failed: ${rollbackMessage}`;
        }
      }
      setError(message);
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

  const updateAreaPresentation = (patch: Partial<AnimatedHeroPresentation>) => {
    setAreaPresentation(current => ({
      ...current,
      ...patch,
      cta: {enabled: false},
    }));
  };

  const saveAreaAppearance = async () => {
    try {
      setAreaSaving(true);
      setError(null);
      const saved = await updateAnimatedHeroAreaConfig({
        ...areaPresentation,
        cta: {enabled: false},
      });
      setAreaPresentation(current => ensureAreaStateDefaults({
        ...current,
        ...saved,
      }));
      setJsonDirty(false);
      setNotice('Animation Area appearance saved.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save animation-area appearance');
    } finally {
      setAreaSaving(false);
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

      <section className="space-y-6 rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-pink-600">ANIMATION AREA APPEARANCE</p>
            <h3 className="mt-1 text-lg font-black text-zinc-900">Common Home presentation</h3>
            <p className="mt-1 max-w-3xl text-sm text-zinc-500">One shared background sits behind the header, Quick Delivery/Takeaway, categories and hero. Category styling is explicitly configured for Light/Dark × Hero/No Hero.</p>
          </div>
          <button type="button" onClick={() => void saveAreaAppearance()} disabled={areaSaving} className="rounded-2xl bg-[#cf1f68] px-4 py-2.5 text-sm font-black text-white disabled:opacity-50">{areaSaving ? 'Saving…' : 'Save Area Appearance'}</button>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-zinc-200 p-4">
            <p className="text-sm font-black text-zinc-900">Common background</p>
            <div className="mt-4 space-y-4">
              <select value={areaPresentation.background?.type ?? 'solid'} onChange={event => updateAreaPresentation({background: {...areaPresentation.background, type: event.target.value === 'gradient' ? 'gradient' : 'solid'}})} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm">
                <option value="solid">Solid</option>
                <option value="gradient">Gradient</option>
              </select>
              <ColorField label="Base color" value={areaPresentation.background?.color} onChange={color => updateAreaPresentation({background: {...areaPresentation.background, color}})} />
              <div className="grid gap-4 sm:grid-cols-2">
                <ColorField label="Gradient start" value={areaPresentation.background?.startColor} onChange={startColor => updateAreaPresentation({background: {...areaPresentation.background, startColor}})} />
                <ColorField label="Gradient end" value={areaPresentation.background?.endColor} onChange={endColor => updateAreaPresentation({background: {...areaPresentation.background, endColor}})} />
              </div>
              <NumberField label="Gradient angle" value={areaPresentation.background?.angle ?? 90} onChange={angle => updateAreaPresentation({background: {...areaPresentation.background, angle}})} min={0} max={360} />
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200 p-4">
            <p className="text-sm font-black text-zinc-900">Quick Delivery + Takeaway parent surface — 4 explicit states</p>
            <p className="mt-1 text-xs text-zinc-500">Configure the reusable parent independently for Light/Dark × Hero/No Hero. Default mode is Glass.</p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {ANIMATION_VISUAL_STATES.map(state => {
                const current = areaPresentation.quickTakeawayParent?.states?.[state.key] ?? areaPresentation.quickTakeawayParent ?? DEFAULT_GLASS_PARENT;
                return (
                  <details key={state.key} className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4" open={previewStateKey === state.key}>
                    <summary className="cursor-pointer text-sm font-black text-zinc-900">{state.label}</summary>
                    <div className="mt-4">
                      <SurfaceEditor
                        label={`${state.label} parent surface`}
                        value={current}
                        onChange={next => updateAreaPresentation({
                          quickTakeawayParent: {
                            ...(areaPresentation.quickTakeawayParent ?? DEFAULT_GLASS_PARENT),
                            states: {
                              ...(areaPresentation.quickTakeawayParent?.states ?? {}),
                              [state.key]: next,
                            },
                          },
                        })}
                      />
                    </div>
                  </details>
                );
              })}
            </div>
          </div>
        </div>

        <details className="rounded-2xl border border-zinc-200 p-4" open>
          <summary className="cursor-pointer text-sm font-black text-zinc-900">4 explicit category visual states</summary>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {ANIMATION_VISUAL_STATES.map(state => {
              const currentState = areaPresentation.categories?.states?.[state.key] ?? DEFAULT_CATEGORY_STATE;
              return (
                <details key={state.key} className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4" open={previewStateKey === state.key}>
                  <summary className="cursor-pointer">
                    <span className="text-sm font-black text-zinc-900">{state.label}</span>
                    <span className="mt-1 block text-xs text-zinc-500">{state.description}</span>
                  </summary>
                  <div className="mt-4">
                    <CategoryStateEditor
                      state={currentState}
                      onChange={next => updateAreaPresentation({
                        categories: {
                          ...(areaPresentation.categories ?? {}),
                          states: {
                            ...(areaPresentation.categories?.states ?? {}),
                            [state.key]: next,
                          },
                        },
                      })}
                    />
                  </div>
                </details>
              );
            })}
          </div>
        </details>

        <details className="rounded-2xl border border-zinc-200 p-4">
          <summary className="cursor-pointer text-sm font-black text-zinc-900">Header — same 4 visual states</summary>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {ANIMATION_VISUAL_STATES.map(state => {
              const header = areaPresentation.header?.states?.[state.key] ?? {};
              return (
                <div key={state.key} className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4">
                  <p className="mb-3 text-sm font-black text-zinc-900">{state.label}</p>
                  <div className="grid gap-3">
                    <ColorField label="Label" value={header.labelColor} onChange={color => updateAreaPresentation({header: {...areaPresentation.header, states: {...(areaPresentation.header?.states ?? {}), [state.key]: {...header, labelColor: color}}}})} />
                    <ColorField label="Text" value={header.textColor} onChange={color => updateAreaPresentation({header: {...areaPresentation.header, states: {...(areaPresentation.header?.states ?? {}), [state.key]: {...header, textColor: color}}}})} />
                    <ColorField label="Meta" value={header.metaColor} onChange={color => updateAreaPresentation({header: {...areaPresentation.header, states: {...(areaPresentation.header?.states ?? {}), [state.key]: {...header, metaColor: color}}}})} />
                    <ColorField label="Icon" value={header.iconColor} onChange={color => updateAreaPresentation({header: {...areaPresentation.header, states: {...(areaPresentation.header?.states ?? {}), [state.key]: {...header, iconColor: color}}}})} />
                    <ColorField label="Cart background" value={header.cartBackgroundColor} onChange={color => updateAreaPresentation({header: {...areaPresentation.header, states: {...(areaPresentation.header?.states ?? {}), [state.key]: {...header, cartBackgroundColor: color}}}})} />
                    <ColorField label="Cart border" value={header.cartBorderColor} onChange={color => updateAreaPresentation({header: {...areaPresentation.header, states: {...(areaPresentation.header?.states ?? {}), [state.key]: {...header, cartBorderColor: color}}}})} />
                    <SurfaceEditor label="Cart surface" value={header.cartSurface} onChange={surface => updateAreaPresentation({header: {...areaPresentation.header, states: {...(areaPresentation.header?.states ?? {}), [state.key]: {...header, cartSurface: surface}}}})} />
                  </div>
                </div>
              );
            })}
          </div>
        </details>

        <details className="rounded-2xl border border-zinc-200 p-4">
          <summary className="cursor-pointer text-sm font-black text-zinc-900">Quick Delivery + Takeaway — 4 explicit visual states each</summary>
          <div className="mt-4 space-y-6">
            {([
              ['Quick Delivery', 'quickDelivery', 'bicycle-outline'],
              ['Takeaway', 'takeaway', 'bag-handle-outline'],
            ] as const).map(([label, key, fallbackIcon]) => (
              <div key={key} className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4">
                <p className="text-sm font-black text-zinc-900">{label}</p>
                <p className="mt-1 text-xs text-zinc-500">Independent Light/Dark × Hero/No Hero visual controls. Business logic is unchanged.</p>
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  {ANIMATION_VISUAL_STATES.map(state => {
                    const base = (areaPresentation[key] as AnimatedHeroVisualConfig | undefined)
                      ?? (DEFAULT_AREA_PRESENTATION[key] as AnimatedHeroVisualConfig);
                    const current = base?.states?.[state.key] ?? base ?? {};
                    return (
                      <details key={state.key} className="rounded-2xl border border-zinc-200 bg-white p-4" open={previewStateKey === state.key}>
                        <summary className="cursor-pointer text-sm font-black text-zinc-900">{state.label}</summary>
                        <div className="mt-4">
                          <VisualStateEditor
                            label={`${label} — ${state.label}`}
                            value={{...current, icon: current.icon ?? fallbackIcon}}
                            onChange={next => updateAreaPresentation({
                              [key]: {
                                ...base,
                                states: {
                                  ...(base.states ?? {}),
                                  [state.key]: next,
                                },
                              },
                            } as Partial<AnimatedHeroPresentation>)}
                          />
                        </div>
                      </details>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </details>

        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-semibold text-amber-900">
          Separate native CTA is permanently disabled. “ORDER NOW” inside a GIF/animation remains media content; this UI only controls the whole-hero tap action.
        </div>
      </section>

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

              <section className="rounded-2xl border border-pink-200 bg-pink-50/50 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-sm font-black text-zinc-900">ONE JSON — complete hero configuration</p>
                    <p className="mt-1 text-xs text-zinc-600">Import one JSON document to populate Hero ID, name, enabled state, start/end window, priority, mediaType and the complete presentation. Media binary stays separate; layout dimensions remain locked to the legacy implementation.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      ref={jsonFileRef}
                      type="file"
                      accept="application/json,.json"
                      className="hidden"
                      onChange={event => void onJsonFileSelected(event.target.files?.[0])}
                    />
                    <button type="button" onClick={() => jsonFileRef.current?.click()} className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-black text-zinc-700">Import ONE JSON</button>
                    <button type="button" onClick={importJsonText} disabled={jsonImporting} className="rounded-xl bg-[#cf1f68] px-3 py-2 text-xs font-black text-white disabled:opacity-50">{jsonImporting ? 'Validating…' : 'Apply ONE JSON'}</button>
                    <button type="button" onClick={exportJson} className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-black text-zinc-700">Export ONE JSON</button>
                  </div>
                </div>
                <textarea
                  value={jsonDraft}
                  onChange={event => setJsonDraft(event.target.value)}
                  rows={14}
                  spellCheck={false}
                  className="mt-3 w-full rounded-xl border border-zinc-200 bg-white px-3 py-3 font-mono text-xs leading-5 outline-none focus:border-pink-400"
                  placeholder='Paste complete hero JSON here…'
                />
                {jsonError ? <p className="mt-2 text-xs font-semibold text-red-700">{jsonError}</p> : null}
                <p className="mt-2 text-[11px] font-semibold text-zinc-500">Expected root: heroId, name, enabled, start, end, priority, mediaType, presentation. Width, height, spacing, padding, margin, icon size and text size are intentionally unsupported. Media binary is never embedded in JSON.</p>
                <p className="mt-1 text-[11px] font-semibold text-zinc-500">Declared media type: {jsonMediaType ?? (mediaFile ? inferMediaType(mediaFile) : editing?.mediaType ?? 'not set')} · Selected binary: {mediaFile?.name ?? 'none'}</p>
              </section>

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
                    <select value={presentation.text?.titleFontWeight ?? '900'} onChange={event => updatePresentation({text: {...presentation.text, titleFontWeight: event.target.value as AnimatedHeroFontWeight}})} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="600">Title 600</option><option value="700">Title 700</option><option value="800">Title 800</option><option value="900">Title 900</option></select>
                    <select value={presentation.text?.subtitleFontWeight ?? '600'} onChange={event => updatePresentation({text: {...presentation.text, subtitleFontWeight: event.target.value as AnimatedHeroFontWeight}})} className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"><option value="400">Subtitle 400</option><option value="500">Subtitle 500</option><option value="600">Subtitle 600</option><option value="700">Subtitle 700</option></select>
                  </div>
                  <label className="space-y-2"><span className="text-sm font-bold text-zinc-700">Font family (native-supported names only)</span><input value={presentation.text?.fontFamily ?? ''} onChange={event => updatePresentation({text: {...presentation.text, fontFamily: event.target.value}})} className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm" placeholder="Optional" /></label>
                </div>
              </details>

              <details open className="rounded-2xl border border-zinc-200 p-4">
                <summary className="cursor-pointer text-sm font-black text-zinc-900">Hero tap action / CTA</summary>
                <div className="mt-4 grid gap-4">
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-900">
                    Native CTA is disabled. This prevents a second “ORDER NOW” button from being injected over GIF/animation content.
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <select
                      value={presentation.heroAction?.type ?? 'menu'}
                      onChange={event => {
                        const type = event.target.value as AnimatedHeroAction['type'];
                        const currentValue = presentation.heroAction && 'value' in presentation.heroAction ? presentation.heroAction.value : '';
                        const next: AnimatedHeroAction = type === 'category' || type === 'external-url' ? {type, value: currentValue} : {type};
                        updatePresentation({heroAction: next, cta: {...presentation.cta, enabled: false}});
                      }}
                      className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"
                    >
                      <option value="menu">Open Menu</option>
                      <option value="category">Open Category</option>
                      <option value="cart">Open Cart</option>
                      <option value="orders">Open Orders</option>
                      <option value="external-url">Open HTTPS URL</option>
                    </select>
                    {presentation.heroAction && 'value' in presentation.heroAction ? (
                      <input
                        value={presentation.heroAction.value}
                        onChange={event => updatePresentation({heroAction: {type: presentation.heroAction?.type === 'external-url' ? 'external-url' : 'category', value: event.target.value}, cta: {...presentation.cta, enabled: false}})}
                        placeholder={presentation.heroAction.type === 'external-url' ? 'https://...' : 'Category e.g. Pizza'}
                        className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"
                      />
                    ) : (
                      <div className="rounded-xl bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-500">Whole-hero tap uses existing safe app navigation.</div>
                    )}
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
                <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
                  {ANIMATION_VISUAL_STATES.map(state => (
                    <button
                      key={state.key}
                      type="button"
                      onClick={() => setPreviewStateKey(state.key)}
                      className={`rounded-xl border px-3 py-2 text-left text-xs font-black ${previewStateKey === state.key ? 'border-pink-500 bg-pink-50 text-pink-700' : 'border-zinc-200 bg-white text-zinc-700'}`}
                    >
                      {state.label}
                    </button>
                  ))}
                </div>
                <div className="mb-4 rounded-2xl bg-white/70 px-3 py-2 text-xs font-semibold text-zinc-600">Preview state: {ANIMATION_VISUAL_STATES.find(state => state.key === previewStateKey)?.label}</div>
                <div className="grid gap-5 xl:grid-cols-[320px_1fr]">
                  <PreviewFrame width={320} viewportHeight={760} presentation={{...areaPresentation, ...presentation, background: areaPresentation.background, header: areaPresentation.header, categories: areaPresentation.categories, quickTakeawayParent: areaPresentation.quickTakeawayParent, quickDelivery: areaPresentation.quickDelivery, takeaway: areaPresentation.takeaway, cta: {enabled: false}, heroAction: presentation.heroAction}} mediaUrl={previewUrl} mediaType={mediaTypeForPreview} stateKey={previewStateKey} heroPresent={Boolean(previewUrl && mediaTypeForPreview)} />
                  <PreviewFrame width={440} viewportHeight={960} presentation={{...areaPresentation, ...presentation, background: areaPresentation.background, header: areaPresentation.header, categories: areaPresentation.categories, quickTakeawayParent: areaPresentation.quickTakeawayParent, quickDelivery: areaPresentation.quickDelivery, takeaway: areaPresentation.takeaway, cta: {enabled: false}, heroAction: presentation.heroAction}} mediaUrl={previewUrl} mediaType={mediaTypeForPreview} stateKey={previewStateKey} heroPresent={Boolean(previewUrl && mediaTypeForPreview)} />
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
