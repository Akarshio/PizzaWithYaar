import AnimatedHeroAreaConfigModel from './animated-hero-area-config.model.js';
import AnimatedHeroModel, {
  ANIMATED_HERO_MEDIA_TYPES,
  type AnimatedHeroMediaType,
  type AnimatedHeroRecord,
} from './animated-hero.model.js';
import type {
  AnimatedHeroAction,
  AnimatedHeroBackground,
  AnimatedHeroCategoryConfig,
  AnimatedHeroHeaderConfig,
  AnimatedHeroPresentation,
  AnimatedHeroSurfaceConfig,
  AnimatedHeroSurfaceStateConfig,
  AnimatedHeroVisualConfig,
  AnimatedHeroVisualStateConfig,
  AnimatedHeroVisualStateKey,
  AnimatedHeroTextConfig,
  AnimatedHeroFontWeight,
} from './animated-hero.types.js';
import {
  assertAnimatedHeroAssetExists,
  buildAnimatedHeroAssetKey,
  createAnimatedHeroUploadUrl,
  publicUrlForAnimatedHeroKey,
} from './animated-hero.storage.js';
import {assertStaticPngAnimatedHeroAsset} from './animated-hero.asset.js';

const SUPPORTED_HERO_ICON_NAMES = new Set([
  'pizza-outline',
  'restaurant-outline',
  'cafe-outline',
  'ice-cream-outline',
  'bicycle-outline',
  'bag-handle-outline',
  'cart-outline',
  'location-outline',
  'flame-outline',
  'heart-outline',
  'sparkles-outline',
]);

function optionalHeroIcon(value: unknown, fieldName: string): string | undefined {
  const icon = optionalString(value, fieldName, 80);
  if (icon === undefined) return undefined;
  if (!SUPPORTED_HERO_ICON_NAMES.has(icon)) {
    throw new Error(`${fieldName} uses an unsupported Ionicons name`);
  }
  return icon;
}

const MEDIA_RULES: Record<
  AnimatedHeroMediaType,
  {
    extensions: string[];
    contentTypes: string[];
    maxBytes: number;
    prefix: string;
  }
> = {
  'lottie-json': {
    extensions: ['.json'],
    contentTypes: ['application/json', 'text/json'],
    maxBytes: 5 * 1024 * 1024,
    prefix: 'lottie',
  },
  dotlottie: {
    extensions: ['.lottie'],
    contentTypes: [
      'application/octet-stream',
      'application/zip',
      'application/x-zip-compressed',
    ],
    maxBytes: 10 * 1024 * 1024,
    prefix: 'dotlottie',
  },
  gif: {
    extensions: ['.gif'],
    contentTypes: ['image/gif'],
    maxBytes: 8 * 1024 * 1024,
    prefix: 'gif',
  },
  png: {
    extensions: ['.png'],
    contentTypes: ['image/png'],
    maxBytes: 8 * 1024 * 1024,
    prefix: 'png',
  },
  mp4: {
    extensions: ['.mp4'],
    contentTypes: ['video/mp4'],
    maxBytes: 25 * 1024 * 1024,
    prefix: 'video',
  },
};

type AnimatedHeroInput = {
  id: string;
  name: string;
  enabled?: boolean;
  startsAt?: string;
  endsAt?: string;
  priority?: number;
  presentation?: AnimatedHeroPresentation;
};

type AnimatedHeroUpdate = Partial<Omit<AnimatedHeroInput, 'id'>> & {
  assetKey?: string;
  mediaType?: AnimatedHeroMediaType;
  contentType?: string;
};

export type AnimatedHeroPublic = {
  id: string;
  name: string;
  enabled: boolean;
  active: boolean;
  mediaType: AnimatedHeroMediaType;
  mediaUrl: string;
  startsAt?: string;
  endsAt?: string;
  priority: number;
  updatedAt?: string;
  presentation?: AnimatedHeroPresentation;
};

export type AnimatedHeroAdmin = AnimatedHeroPublic & {
  assetKey: string;
  contentType?: string;
};

export type AnimatedHeroAreaConfigPublic = {
  key: 'default';
  presentation?: AnimatedHeroPresentation;
  updatedAt?: string;
};

export const isAnimatedHeroMediaType = (
  value: unknown,
): value is AnimatedHeroMediaType =>
  typeof value === 'string' &&
  (ANIMATED_HERO_MEDIA_TYPES as readonly string[]).includes(value);

export function getMediaRule(mediaType: AnimatedHeroMediaType) {
  return MEDIA_RULES[mediaType];
}

function normalizeId(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-');
}

function parseTime(value?: string): number | null {
  if (!value?.trim()) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

function normalizeOptionalDate(
  value: string | undefined,
  fieldName: string,
): string | undefined {
  if (!value?.trim()) return undefined;

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`${fieldName} must be a valid date`);
  }

  return date.toISOString();
}

function normalizePriority(value: number | undefined): number {
  const priority = Number(value ?? 0);
  if (!Number.isFinite(priority)) {
    throw new Error('Priority must be a valid number');
  }
  return priority;
}

function validateWindow(startsAt?: string, endsAt?: string): void {
  const starts = parseTime(startsAt);
  const ends = parseTime(endsAt);

  if (starts !== null && ends !== null && starts > ends) {
    throw new Error('startsAt must be before endsAt');
  }
}

function isHex(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/.test(value);
}

function optionalString(value: unknown, fieldName: string, maxLength: number): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new Error(`${fieldName} must be a string`);
  const normalized = value.trim();
  if (normalized.length > maxLength) throw new Error(`${fieldName} is too long`);
  return normalized || undefined;
}

function optionalHex(value: unknown, fieldName: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (!isHex(value)) throw new Error(`${fieldName} must be a valid HEX color (RRGGBB or RRGGBBAA)`);
  return value.toUpperCase();
}

function optionalFontWeight(
  value: unknown,
  fieldName: string,
): AnimatedHeroFontWeight | undefined {
  const normalized = optionalString(value, fieldName, 6);
  if (normalized === undefined) return undefined;
  if (!['normal', 'bold', '100', '200', '300', '400', '500', '600', '700', '800', '900'].includes(normalized)) {
    throw new Error(`${fieldName} must use a native supported font weight`);
  }
  return normalized as AnimatedHeroFontWeight;
}

function optionalNumber(
  value: unknown,
  fieldName: string,
  min: number,
  max: number,
): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new Error(`${fieldName} must be between ${min} and ${max}`);
  }
  return number;
}

function normalizeAction(value: unknown): AnimatedHeroAction | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object') throw new Error('CTA action must be an object');

  const action = value as {type?: unknown; value?: unknown};
  if (
    action.type !== 'menu' &&
    action.type !== 'category' &&
    action.type !== 'cart' &&
    action.type !== 'orders' &&
    action.type !== 'external-url'
  ) {
    throw new Error('CTA action type is unsupported');
  }

  if (action.type === 'menu' || action.type === 'cart' || action.type === 'orders') {
    return {type: action.type};
  }

  const target = optionalString(action.value, 'CTA action value', 500);
  if (!target) throw new Error(`CTA action value is required for ${action.type}`);

  if (action.type === 'external-url') {
    let url: URL;
    try {
      url = new URL(target);
    } catch {
      throw new Error('CTA external URL must be a valid URL');
    }
    if (url.protocol !== 'https:') {
      throw new Error('CTA external URL must use HTTPS');
    }
    return {type: 'external-url', value: url.toString()};
  }

  return {type: 'category', value: target};
}

function normalizeSurfaceStateConfig(value: unknown, fieldName: string): AnimatedHeroSurfaceStateConfig | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object') throw new Error(`${fieldName} must be an object`);
  const source = value as Record<string, unknown>;
  const mode = source.mode === undefined || source.mode === null || source.mode === ''
    ? 'glass'
    : source.mode === 'transparent' || source.mode === 'glass' || source.mode === 'solid' || source.mode === 'gradient'
      ? source.mode
      : (() => { throw new Error(`${fieldName}.mode must be transparent, glass, solid or gradient`); })();

  return {
    mode,
    tintColor: optionalHex(source.tintColor, `${fieldName}.tintColor`),
    opacity: optionalNumber(source.opacity, `${fieldName}.opacity`, 0, 1),
    borderColor: optionalHex(source.borderColor, `${fieldName}.borderColor`),
    borderOpacity: optionalNumber(source.borderOpacity, `${fieldName}.borderOpacity`, 0, 1),
    borderWidth: optionalNumber(source.borderWidth, `${fieldName}.borderWidth`, 0, 8),
    radius: optionalNumber(source.radius, `${fieldName}.radius`, 0, 48),
    shadowColor: optionalHex(source.shadowColor, `${fieldName}.shadowColor`),
    shadowOpacity: optionalNumber(source.shadowOpacity, `${fieldName}.shadowOpacity`, 0, 1),
    shadowRadius: optionalNumber(source.shadowRadius, `${fieldName}.shadowRadius`, 0, 40),
    gradientStartColor: optionalHex(source.gradientStartColor, `${fieldName}.gradientStartColor`),
    gradientEndColor: optionalHex(source.gradientEndColor, `${fieldName}.gradientEndColor`),
    gradientAngle: optionalNumber(source.gradientAngle, `${fieldName}.gradientAngle`, 0, 360),
    blurAmount: optionalNumber(source.blurAmount, `${fieldName}.blurAmount`, 0, 100),
  };
}

function normalizeSurfaceConfig(value: unknown, fieldName: string): AnimatedHeroSurfaceConfig | undefined {
  const base = normalizeSurfaceStateConfig(value, fieldName);
  if (!base) return undefined;
  const source = value as Record<string, unknown>;
  const statesValue = source.states;
  if (statesValue === undefined || statesValue === null) return base;
  if (typeof statesValue !== 'object') throw new Error(`${fieldName}.states must be an object`);
  const statesSource = statesValue as Record<string, unknown>;
  const states: Partial<Record<AnimatedHeroVisualStateKey, AnimatedHeroSurfaceStateConfig>> = {};
  const keys: AnimatedHeroVisualStateKey[] = ['lightHero', 'darkHero', 'lightNoHero', 'darkNoHero'];
  for (const key of keys) {
    const normalized = normalizeSurfaceStateConfig(statesSource[key], `${fieldName}.states.${key}`);
    if (normalized) states[key] = normalized;
  }
  return {...base, states};
}

function normalizeVisualStateConfig(value: unknown, fieldName: string): AnimatedHeroVisualStateConfig | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object') throw new Error(`${fieldName} must be an object`);
  const source = value as Record<string, unknown>;
  return {
    surface: normalizeSurfaceConfig(source.surface, `${fieldName}.surface`),
    backgroundColor: optionalHex(source.backgroundColor, `${fieldName}.backgroundColor`),
    activeBackgroundColor: optionalHex(source.activeBackgroundColor, `${fieldName}.activeBackgroundColor`),
    textColor: optionalHex(source.textColor, `${fieldName}.textColor`),
    activeTextColor: optionalHex(source.activeTextColor, `${fieldName}.activeTextColor`),
    iconColor: optionalHex(source.iconColor, `${fieldName}.iconColor`),
    activeIconColor: optionalHex(source.activeIconColor, `${fieldName}.activeIconColor`),
    iconBackgroundColor: optionalHex(source.iconBackgroundColor, `${fieldName}.iconBackgroundColor`),
    activeIconBackgroundColor: optionalHex(source.activeIconBackgroundColor, `${fieldName}.activeIconBackgroundColor`),
    icon: optionalHeroIcon(source.icon, `${fieldName}.icon`),
    borderColor: optionalHex(source.borderColor, `${fieldName}.borderColor`),
    activeBorderColor: optionalHex(source.activeBorderColor, `${fieldName}.activeBorderColor`),
    radius: optionalNumber(source.radius, `${fieldName}.radius`, 0, 40),
    backgroundType:
      source.backgroundType === undefined || source.backgroundType === null || source.backgroundType === ''
        ? undefined
        : source.backgroundType === 'gradient'
          ? 'gradient'
          : source.backgroundType === 'solid'
            ? 'solid'
            : (() => { throw new Error(`${fieldName}.backgroundType must be solid or gradient`); })(),
    gradientStartColor: optionalHex(source.gradientStartColor, `${fieldName}.gradientStartColor`),
    gradientEndColor: optionalHex(source.gradientEndColor, `${fieldName}.gradientEndColor`),
    gradientAngle: optionalNumber(source.gradientAngle, `${fieldName}.gradientAngle`, 0, 360),
    activeGradientStartColor: optionalHex(source.activeGradientStartColor, `${fieldName}.activeGradientStartColor`),
    activeGradientEndColor: optionalHex(source.activeGradientEndColor, `${fieldName}.activeGradientEndColor`),
    activeGradientAngle: optionalNumber(source.activeGradientAngle, `${fieldName}.activeGradientAngle`, 0, 360),
    buttonText: optionalString(source.buttonText, `${fieldName}.buttonText`, 80),
    buttonBackgroundColor: optionalHex(source.buttonBackgroundColor, `${fieldName}.buttonBackgroundColor`),
    buttonTextColor: optionalHex(source.buttonTextColor, `${fieldName}.buttonTextColor`),
    buttonBorderColor: optionalHex(source.buttonBorderColor, `${fieldName}.buttonBorderColor`),
    buttonBorderWidth: optionalNumber(source.buttonBorderWidth, `${fieldName}.buttonBorderWidth`, 0, 8),
    buttonRadius: optionalNumber(source.buttonRadius, `${fieldName}.buttonRadius`, 0, 40),
  };
}

function normalizeVisualConfig(value: unknown, fieldName: string): AnimatedHeroVisualConfig | undefined {
  const base = normalizeVisualStateConfig(value, fieldName);
  if (!base) return undefined;
  const source = value as Record<string, unknown>;
  const statesValue = source.states;
  if (statesValue === undefined || statesValue === null) return base;
  if (typeof statesValue !== 'object') throw new Error(`${fieldName}.states must be an object`);
  const statesSource = statesValue as Record<string, unknown>;
  const states: Partial<Record<AnimatedHeroVisualStateKey, AnimatedHeroVisualStateConfig>> = {};
  const keys: AnimatedHeroVisualStateKey[] = ['lightHero', 'darkHero', 'lightNoHero', 'darkNoHero'];
  for (const key of keys) {
    const normalized = normalizeVisualStateConfig(statesSource[key], `${fieldName}.states.${key}`);
    if (normalized) states[key] = normalized;
  }
  return {...base, states};
}

function normalizeCategoryStateConfig(value: unknown, fieldName: string) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object') throw new Error(`${fieldName} must be an object`);
  const source = value as Record<string, unknown>;
  const itemStyle = (raw: unknown, styleField: string) => {
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw !== 'object') throw new Error(`${styleField} must be an object`);
    const item = raw as Record<string, unknown>;
    return {
      iconColor: optionalHex(item.iconColor, `${styleField}.iconColor`),
      iconOutlineColor: optionalHex(item.iconOutlineColor, `${styleField}.iconOutlineColor`),
      labelColor: optionalHex(item.labelColor, `${styleField}.labelColor`),
      surface: normalizeSurfaceConfig(item.surface, `${styleField}.surface`),
    };
  };
  const normalizeOverrides = (raw: unknown, overrideField: string) =>
    Array.isArray(raw)
      ? raw.map((entry, index) => {
          if (!entry || typeof entry !== 'object') throw new Error(`${overrideField}[${index}] must be an object`);
          const item = entry as Record<string, unknown>;
          const key = optionalString(item.key, `${overrideField}[${index}].key`, 120);
          const icon = optionalHeroIcon(item.icon, `${overrideField}[${index}].icon`);
          if (!key || !icon) throw new Error(`${overrideField}[${index}] requires key and icon`);
          return {key, icon};
        })
      : undefined;
  return {
    iconColor: optionalHex(source.iconColor, `${fieldName}.iconColor`),
    iconOutlineColor: optionalHex(source.iconOutlineColor, `${fieldName}.iconOutlineColor`),
    labelColor: optionalHex(source.labelColor, `${fieldName}.labelColor`),
    surface: normalizeSurfaceConfig(source.surface, `${fieldName}.surface`),
    iconOverrides: normalizeOverrides(source.iconOverrides, `${fieldName}.iconOverrides`),
    selected: itemStyle(source.selected, `${fieldName}.selected`),
    unselected: itemStyle(source.unselected, `${fieldName}.unselected`),
  };
}

function normalizeStateMap(value: unknown, fieldName: string) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object') throw new Error(`${fieldName} must be an object`);
  const source = value as Record<string, unknown>;
  const keys: AnimatedHeroVisualStateKey[] = ['lightHero', 'darkHero', 'lightNoHero', 'darkNoHero'];
  const result: Partial<Record<AnimatedHeroVisualStateKey, ReturnType<typeof normalizeCategoryStateConfig>>> = {};
  for (const key of keys) {
    const normalized = normalizeCategoryStateConfig(source[key], `${fieldName}.${key}`);
    if (normalized) result[key] = normalized;
  }
  return result;
}

function normalizeHeaderStateMap(value: unknown, fieldName: string) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object') throw new Error(`${fieldName} must be an object`);
  const source = value as Record<string, unknown>;
  const keys: AnimatedHeroVisualStateKey[] = ['lightHero', 'darkHero', 'lightNoHero', 'darkNoHero'];
  const result: Partial<Record<AnimatedHeroVisualStateKey, AnimatedHeroHeaderConfig>> = {};
  for (const key of keys) {
    const raw = source[key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== 'object') throw new Error(`${fieldName}.${key} must be an object`);
    const item = raw as Record<string, unknown>;
    result[key] = {
      labelColor: optionalHex(item.labelColor, `${fieldName}.${key}.labelColor`),
      textColor: optionalHex(item.textColor, `${fieldName}.${key}.textColor`),
      metaColor: optionalHex(item.metaColor, `${fieldName}.${key}.metaColor`),
      iconColor: optionalHex(item.iconColor, `${fieldName}.${key}.iconColor`),
      cartBackgroundColor: optionalHex(item.cartBackgroundColor, `${fieldName}.${key}.cartBackgroundColor`),
      cartBorderColor: optionalHex(item.cartBorderColor, `${fieldName}.${key}.cartBorderColor`),
      cartSurface: normalizeSurfaceConfig(item.cartSurface, `${fieldName}.${key}.cartSurface`),
    };
  }
  return result;
}

const LOCKED_LAYOUT_KEYS = new Set([
  'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight',
  'iconSize', 'fontSize', 'eyebrowFontSize', 'titleFontSize', 'subtitleFontSize',
  'padding', 'paddingHorizontal', 'paddingVertical', 'margin', 'marginHorizontal',
  'marginVertical', 'gap', 'rowGap', 'columnGap', 'spacing',
  'buttonHeight', 'buttonPaddingHorizontal', 'buttonPaddingVertical', 'buttonFontSize',
]);

function sanitizeLockedLayoutFields(value: unknown, reject: boolean, path = 'presentation'): unknown {
  if (Array.isArray(value)) {
    return value.map((entry, index) => sanitizeLockedLayoutFields(entry, reject, `${path}[${index}]`));
  }
  if (!value || typeof value !== 'object') return value;

  const source = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(source)) {
    if (LOCKED_LAYOUT_KEYS.has(key)) {
      if (reject) {
        throw new Error(`${path}.${key} is locked; layout dimensions cannot be configured`);
      }
      continue;
    }
    result[key] = sanitizeLockedLayoutFields(child, reject, `${path}.${key}`);
  }
  return result;
}

const PRESENTATION_ALLOWED_KEYS = new Set([
  'background', 'text', 'cta', 'heroAction', 'header', 'categories',
  'quickTakeawayParent', 'quickDelivery', 'takeaway',
]);
const BACKGROUND_ALLOWED_KEYS = new Set([
  'type', 'color', 'startColor', 'endColor', 'angle', 'borderColor', 'borderWidth', 'radius',
]);
const TEXT_ALLOWED_KEYS = new Set([
  'eyebrow', 'title', 'subtitle', 'color', 'eyebrowColor', 'titleColor', 'subtitleColor',
  'fontFamily', 'eyebrowFontWeight', 'titleFontWeight', 'subtitleFontWeight', 'alignment',
]);
const CTA_ALLOWED_KEYS = new Set(['enabled', 'action']);
const ACTION_ALLOWED_KEYS = new Set(['type', 'value']);
const HEADER_ALLOWED_KEYS = new Set([
  'labelColor', 'textColor', 'metaColor', 'iconColor', 'cartBackgroundColor', 'cartBorderColor',
  'cartSurface', 'states',
]);
const CATEGORY_ALLOWED_KEYS = new Set([
  'labelColor', 'iconColor', 'chipBackgroundColor', 'chipBorderColor', 'iconOverrides', 'states',
]);
const CATEGORY_STATE_ALLOWED_KEYS = new Set([
  'iconColor', 'iconOutlineColor', 'labelColor', 'surface', 'iconOverrides', 'selected', 'unselected',
]);
const CATEGORY_ITEM_ALLOWED_KEYS = new Set(['iconColor', 'iconOutlineColor', 'labelColor', 'surface']);
const VISUAL_ALLOWED_KEYS = new Set([
  'surface', 'backgroundColor', 'activeBackgroundColor', 'textColor', 'activeTextColor',
  'iconColor', 'activeIconColor', 'iconBackgroundColor', 'activeIconBackgroundColor', 'icon',
  'borderColor', 'activeBorderColor', 'radius', 'backgroundType', 'gradientStartColor',
  'gradientEndColor', 'gradientAngle', 'activeGradientStartColor', 'activeGradientEndColor',
  'activeGradientAngle', 'buttonText', 'buttonBackgroundColor', 'buttonTextColor',
  'buttonBorderColor', 'buttonBorderWidth', 'buttonRadius', 'states',
]);
const SURFACE_ALLOWED_KEYS = new Set([
  'mode', 'tintColor', 'opacity', 'borderColor', 'borderOpacity', 'borderWidth', 'radius',
  'shadowColor', 'shadowOpacity', 'shadowRadius', 'gradientStartColor', 'gradientEndColor',
  'gradientAngle', 'blurAmount', 'states',
]);
const VISUAL_STATE_KEYS: AnimatedHeroVisualStateKey[] = [
  'lightHero', 'darkHero', 'lightNoHero', 'darkNoHero',
];

function assertKnownKeys(value: unknown, allowed: Set<string>, path: string): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${path} must be an object`);
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (!allowed.has(key)) throw new Error(`${path}.${key} is unsupported`);
  }
}

function assertPresentationShape(value: unknown): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Presentation must be an object');
  }
  const source = value as Record<string, unknown>;
  assertKnownKeys(source, PRESENTATION_ALLOWED_KEYS, 'presentation');

  if (source.background !== undefined) assertKnownKeys(source.background, BACKGROUND_ALLOWED_KEYS, 'presentation.background');
  if (source.text !== undefined) assertKnownKeys(source.text, TEXT_ALLOWED_KEYS, 'presentation.text');

  if (source.cta !== undefined) {
    assertKnownKeys(source.cta, CTA_ALLOWED_KEYS, 'presentation.cta');
    const cta = source.cta as Record<string, unknown>;
    if (cta.enabled !== undefined && cta.enabled !== false) {
      throw new Error('presentation.cta.enabled must remain false');
    }
    if (cta.action !== undefined) assertKnownKeys(cta.action, ACTION_ALLOWED_KEYS, 'presentation.cta.action');
  }

  const validateActionShape = (action: unknown, path: string) => {
    if (action === undefined) return;
    assertKnownKeys(action, ACTION_ALLOWED_KEYS, path);
  };
  validateActionShape(source.heroAction, 'presentation.heroAction');

  const validateSurfaceShape = (value: unknown, path: string) => {
    if (value === undefined || value === null) return;
    assertKnownKeys(value, SURFACE_ALLOWED_KEYS, path);
    const surface = value as Record<string, unknown>;
    if (surface.states !== undefined) {
      assertKnownKeys(surface.states, new Set(VISUAL_STATE_KEYS), `${path}.states`);
      const states = surface.states as Record<string, unknown>;
      for (const key of VISUAL_STATE_KEYS) {
        if (states[key] !== undefined) validateSurfaceShape(states[key], `${path}.states.${key}`);
      }
    }
  };

  const validateCategoryItemShape = (value: unknown, path: string) => {
    if (value === undefined || value === null) return;
    assertKnownKeys(value, CATEGORY_ITEM_ALLOWED_KEYS, path);
    const item = value as Record<string, unknown>;
    validateSurfaceShape(item.surface, `${path}.surface`);
  };

  if (source.header !== undefined) {
    assertKnownKeys(source.header, HEADER_ALLOWED_KEYS, 'presentation.header');
    const header = source.header as Record<string, unknown>;
    validateSurfaceShape(header.cartSurface, 'presentation.header.cartSurface');
    if (header.states !== undefined) {
      assertKnownKeys(header.states, new Set(VISUAL_STATE_KEYS), 'presentation.header.states');
      const states = header.states as Record<string, unknown>;
      for (const key of VISUAL_STATE_KEYS) {
        const item = states[key];
        if (item === undefined) continue;
        assertKnownKeys(item, HEADER_ALLOWED_KEYS, `presentation.header.states.${key}`);
        validateSurfaceShape((item as Record<string, unknown>).cartSurface, `presentation.header.states.${key}.cartSurface`);
      }
    }
  }

  if (source.categories !== undefined) {
    assertKnownKeys(source.categories, CATEGORY_ALLOWED_KEYS, 'presentation.categories');
    const categories = source.categories as Record<string, unknown>;
    if (categories.iconOverrides !== undefined && !Array.isArray(categories.iconOverrides)) {
      throw new Error('presentation.categories.iconOverrides must be an array');
    }
    if (categories.states !== undefined) {
      assertKnownKeys(categories.states, new Set(VISUAL_STATE_KEYS), 'presentation.categories.states');
      const states = categories.states as Record<string, unknown>;
      for (const key of VISUAL_STATE_KEYS) {
        const item = states[key];
        if (item === undefined) continue;
        assertKnownKeys(item, CATEGORY_STATE_ALLOWED_KEYS, `presentation.categories.states.${key}`);
        const state = item as Record<string, unknown>;
        validateSurfaceShape(state.surface, `presentation.categories.states.${key}.surface`);
        validateCategoryItemShape(state.selected, `presentation.categories.states.${key}.selected`);
        validateCategoryItemShape(state.unselected, `presentation.categories.states.${key}.unselected`);
        if (state.iconOverrides !== undefined && !Array.isArray(state.iconOverrides)) {
          throw new Error(`presentation.categories.states.${key}.iconOverrides must be an array`);
        }
      }
    }
  }

  validateSurfaceShape(source.quickTakeawayParent, 'presentation.quickTakeawayParent');

  const validateVisualShape = (value: unknown, path: string) => {
    if (value === undefined || value === null) return;
    assertKnownKeys(value, VISUAL_ALLOWED_KEYS, path);
    const visual = value as Record<string, unknown>;
    validateSurfaceShape(visual.surface, `${path}.surface`);
    if (visual.states !== undefined) {
      assertKnownKeys(visual.states, new Set(VISUAL_STATE_KEYS), `${path}.states`);
      const states = visual.states as Record<string, unknown>;
      for (const key of VISUAL_STATE_KEYS) {
        if (states[key] !== undefined) validateVisualShape(states[key], `${path}.states.${key}`);
      }
    }
  };

  validateVisualShape(source.quickDelivery, 'presentation.quickDelivery');
  validateVisualShape(source.takeaway, 'presentation.takeaway');
};

function normalizePresentation(value: unknown, rejectLockedLayoutFields = false): AnimatedHeroPresentation | undefined {
  if (value === undefined || value === null) return undefined;
  const sanitized = sanitizeLockedLayoutFields(value, rejectLockedLayoutFields);
  if (rejectLockedLayoutFields) assertPresentationShape(sanitized);
  if (typeof sanitized !== 'object' || sanitized === null || Array.isArray(sanitized)) throw new Error('Presentation must be an object');

  const source = sanitized as Record<string, unknown>;
  const backgroundSource = (source.background ?? {}) as Record<string, unknown>;
  const textSource = (source.text ?? {}) as Record<string, unknown>;
  const ctaSource = (source.cta ?? {}) as Record<string, unknown>;
  const headerSource = (source.header ?? {}) as Record<string, unknown>;
  const categoriesSource = (source.categories ?? {}) as Record<string, unknown>;
  const quickTakeawayParent = normalizeSurfaceConfig(source.quickTakeawayParent, 'quickTakeawayParent');
  const heroAction = normalizeAction(source.heroAction ?? ctaSource.action);

  const background: AnimatedHeroBackground | undefined = source.background
    ? {
        type:
          backgroundSource.type === 'gradient' ? 'gradient' : 'solid',
        color: optionalHex(backgroundSource.color, 'background.color'),
        startColor: optionalHex(backgroundSource.startColor, 'background.startColor'),
        endColor: optionalHex(backgroundSource.endColor, 'background.endColor'),
        angle: optionalNumber(backgroundSource.angle, 'background.angle', 0, 360),
        borderColor: optionalHex(backgroundSource.borderColor, 'background.borderColor'),
        borderWidth: optionalNumber(backgroundSource.borderWidth, 'background.borderWidth', 0, 8),
        radius: optionalNumber(backgroundSource.radius, 'background.radius', 0, 40),
      }
    : undefined;

  const text: AnimatedHeroTextConfig | undefined = source.text
    ? {
        eyebrow: optionalString(textSource.eyebrow, 'text.eyebrow', 120),
        title: optionalString(textSource.title, 'text.title', 180),
        subtitle: optionalString(textSource.subtitle, 'text.subtitle', 300),
        color: optionalHex(textSource.color, 'text.color'),
        eyebrowColor: optionalHex(textSource.eyebrowColor, 'text.eyebrowColor'),
        titleColor: optionalHex(textSource.titleColor, 'text.titleColor'),
        subtitleColor: optionalHex(textSource.subtitleColor, 'text.subtitleColor'),
        fontFamily: optionalString(textSource.fontFamily, 'text.fontFamily', 100),
            eyebrowFontWeight: optionalFontWeight(textSource.eyebrowFontWeight, 'text.eyebrowFontWeight'),
            titleFontWeight: optionalFontWeight(textSource.titleFontWeight, 'text.titleFontWeight'),
            subtitleFontWeight: optionalFontWeight(textSource.subtitleFontWeight, 'text.subtitleFontWeight'),
        alignment:
          textSource.alignment === 'center' || textSource.alignment === 'right'
            ? textSource.alignment
            : 'left',
      }
    : undefined;

  const cta: AnimatedHeroPresentation['cta'] = source.cta
    ? {
        // Native CTA overlay is intentionally disabled. Hero actions remain separately configurable.
        enabled: false,
        action: normalizeAction(ctaSource.action),
      }
    : undefined;

  const header: AnimatedHeroHeaderConfig | undefined = source.header
    ? {
        labelColor: optionalHex(headerSource.labelColor, 'header.labelColor'),
        textColor: optionalHex(headerSource.textColor, 'header.textColor'),
        metaColor: optionalHex(headerSource.metaColor, 'header.metaColor'),
        iconColor: optionalHex(headerSource.iconColor, 'header.iconColor'),
        cartBackgroundColor: optionalHex(headerSource.cartBackgroundColor, 'header.cartBackgroundColor'),
        cartBorderColor: optionalHex(headerSource.cartBorderColor, 'header.cartBorderColor'),
        cartSurface: normalizeSurfaceConfig(headerSource.cartSurface, 'header.cartSurface'),
        states: normalizeHeaderStateMap(headerSource.states, 'header.states'),
      }
    : undefined;

  const categories: AnimatedHeroCategoryConfig | undefined = source.categories
    ? {
        labelColor: optionalHex(categoriesSource.labelColor, 'categories.labelColor'),
        iconColor: optionalHex(categoriesSource.iconColor, 'categories.iconColor'),
        chipBackgroundColor: optionalHex(categoriesSource.chipBackgroundColor, 'categories.chipBackgroundColor'),
        chipBorderColor: optionalHex(categoriesSource.chipBorderColor, 'categories.chipBorderColor'),
        states: normalizeStateMap(categoriesSource.states, 'categories.states'),
        iconOverrides: Array.isArray(categoriesSource.iconOverrides)
          ? categoriesSource.iconOverrides.map((entry, index) => {
              if (!entry || typeof entry !== 'object') {
                throw new Error(`categories.iconOverrides[${index}] must be an object`);
              }
              const item = entry as Record<string, unknown>;
              const key = optionalString(item.key, `categories.iconOverrides[${index}].key`, 120);
              const icon = optionalHeroIcon(item.icon, `categories.iconOverrides[${index}].icon`);
              if (!key || !icon) {
                throw new Error(`categories.iconOverrides[${index}] requires key and icon`);
              }
              return {key, icon};
            })
          : undefined,
      }
    : undefined;

  return {
    background,
    text,
    cta,
    heroAction,
    header,
    categories,
    quickTakeawayParent,
    quickDelivery: normalizeVisualConfig(source.quickDelivery, 'quickDelivery'),
    takeaway: normalizeVisualConfig(source.takeaway, 'takeaway'),
  };
}

function isWithinWindow(item: AnimatedHeroRecord, now = Date.now()): boolean {
  if (!item.enabled || !item.assetKey || !item.mediaType) return false;

  const starts = parseTime(item.startsAt);
  const ends = parseTime(item.endsAt);

  if (starts === null && item.startsAt?.trim()) return false;
  if (ends === null && item.endsAt?.trim()) return false;

  if (starts !== null && now < starts) return false;
  if (ends !== null && now > ends) return false;

  return true;
}

function toPublic(item: AnimatedHeroRecord, active = false): AnimatedHeroPublic {
  if (!item.assetKey || !item.mediaType) {
    throw new Error('Animated hero media is missing');
  }

  return {
    id: item.id,
    name: item.name,
    enabled: item.enabled,
    active,
    mediaType: item.mediaType,
    mediaUrl: publicUrlForAnimatedHeroKey(item.assetKey),
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    priority: Number(item.priority ?? 0),
    updatedAt: item.updatedAt?.toISOString(),
    presentation: normalizePresentation(item.presentation),
  };
}

function toAdmin(item: AnimatedHeroRecord): AnimatedHeroAdmin {
  return {
    id: item.id,
    name: item.name,
    enabled: item.enabled,
    active: isWithinWindow(item),
    mediaType: item.mediaType ?? 'lottie-json',
    mediaUrl: item.assetKey ? publicUrlForAnimatedHeroKey(item.assetKey) : '',
    assetKey: item.assetKey ?? '',
    contentType: item.contentType,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    priority: Number(item.priority ?? 0),
    updatedAt: item.updatedAt?.toISOString(),
    presentation: normalizePresentation(item.presentation),
  };
}

async function findById(id: string): Promise<AnimatedHeroRecord> {
  const item = await AnimatedHeroModel.findOne({id: normalizeId(id)}).lean();

  if (!item) throw new Error('Animated hero not found');
  return item as AnimatedHeroRecord;
}

export async function getAnimatedHeroes(): Promise<AnimatedHeroAdmin[]> {
  const items = await AnimatedHeroModel.find()
    .sort({priority: -1, createdAt: -1})
    .lean();

  return items.map(item => toAdmin(item as AnimatedHeroRecord));
}

export async function getActiveAnimatedHero(): Promise<AnimatedHeroPublic | null> {
  const items = await AnimatedHeroModel.find({enabled: true})
    .sort({priority: -1, createdAt: -1})
    .lean();

  const active = items.find(item => isWithinWindow(item as AnimatedHeroRecord));

  return active ? toPublic(active as AnimatedHeroRecord, true) : null;
}

export async function getAnimatedHeroAreaConfig(): Promise<AnimatedHeroAreaConfigPublic> {
  const item = await AnimatedHeroAreaConfigModel.findOne({key: 'default'}).lean();
  if (!item) return {key: 'default'};
  return {
    key: 'default',
    presentation: normalizePresentation(item.presentation),
    updatedAt: item.updatedAt?.toISOString(),
  };
}

export async function updateAnimatedHeroAreaConfig(
  presentation: unknown,
): Promise<AnimatedHeroAreaConfigPublic> {
  const normalized = normalizePresentation(presentation, true);
  const item = await AnimatedHeroAreaConfigModel.findOneAndUpdate(
    {key: 'default'},
    {key: 'default', presentation: normalized},
    {new: true, upsert: true, setDefaultsOnInsert: true},
  ).lean();

  return {
    key: 'default',
    presentation: normalizePresentation(item?.presentation),
    updatedAt: item?.updatedAt?.toISOString(),
  };
}

export async function createAnimatedHero(data: AnimatedHeroInput) {
  const id = normalizeId(data.id);
  const name = data.name.trim();

  if (!id) throw new Error('Animated hero ID is required');
  if (!name) throw new Error('Animated hero name is required');
  if (await AnimatedHeroModel.exists({id})) {
    throw new Error('An animated hero with this ID already exists');
  }

  const startsAt = normalizeOptionalDate(data.startsAt, 'startsAt');
  const endsAt = normalizeOptionalDate(data.endsAt, 'endsAt');
  validateWindow(startsAt, endsAt);
  const presentation = normalizePresentation(data.presentation, true);

  const item = await AnimatedHeroModel.create({
    id,
    name,
    enabled: data.enabled !== false,
    startsAt,
    endsAt,
    priority: normalizePriority(data.priority),
    presentation,
  });

  return toAdmin(item.toObject() as AnimatedHeroRecord);
}

async function validateAndInspectUploadedHeroAsset(
  id: string,
  mediaType: AnimatedHeroMediaType,
  assetKey: string,
): Promise<{contentType?: string}> {
  const rule = getMediaRule(mediaType);
  const prefix = `${rule.prefix}/animated-hero/${id}/`;
  const extension = rule.extensions[0];

  if (!assetKey.startsWith(prefix) || !assetKey.toLowerCase().endsWith(extension)) {
    throw new Error('Invalid animated hero asset key for selected media type');
  }

  const metadata = await assertAnimatedHeroAssetExists(assetKey);
  if (typeof metadata.size === 'number' && metadata.size > rule.maxBytes) {
    throw new Error(
      `Animated hero file is too large. Maximum size is ${Math.round(
        rule.maxBytes / (1024 * 1024),
      )} MB`,
    );
  }

  if (
    metadata.contentType &&
    !rule.contentTypes.includes(metadata.contentType.toLowerCase())
  ) {
    throw new Error('Uploaded asset has an unsupported content type');
  }

  if (mediaType === 'png') {
    const png = await assertStaticPngAnimatedHeroAsset(assetKey, rule.maxBytes);
    if (png.width < 2 || png.height < 2) {
      throw new Error('PNG hero dimensions are invalid');
    }
    const ratio = png.width / png.height;
    if (!Number.isFinite(ratio) || ratio <= 0.5 || ratio > 10) {
      throw new Error('PNG hero aspect ratio must be between 0.5:1 and 10:1');
    }
  }

  return {contentType: metadata.contentType};
}

export async function updateAnimatedHero(id: string, data: AnimatedHeroUpdate) {
  const current = await findById(id);

  const startsAt =
    data.startsAt === undefined
      ? current.startsAt
      : normalizeOptionalDate(data.startsAt, 'startsAt');
  const endsAt =
    data.endsAt === undefined
      ? current.endsAt
      : normalizeOptionalDate(data.endsAt, 'endsAt');

  validateWindow(startsAt, endsAt);

  const name = data.name?.trim() || current.name;
  if (!name) throw new Error('Animated hero name is required');

  const presentation =
    data.presentation === undefined
      ? current.presentation
      : normalizePresentation(data.presentation, true);

  const hasAssetPatch =
    data.assetKey !== undefined ||
    data.mediaType !== undefined ||
    data.contentType !== undefined;

  let mediaPatch: {
    assetKey: string;
    mediaType: AnimatedHeroMediaType;
    contentType?: string;
  } | null = null;

  if (hasAssetPatch) {
    if (!data.assetKey || !data.mediaType) {
      throw new Error('assetKey and mediaType are required together');
    }
    if (!isAnimatedHeroMediaType(data.mediaType)) {
      throw new Error('Unsupported animated hero media type');
    }

    const metadata = await validateAndInspectUploadedHeroAsset(
      current.id,
      data.mediaType,
      data.assetKey,
    );
    mediaPatch = {
      assetKey: data.assetKey,
      mediaType: data.mediaType,
      contentType: metadata.contentType ?? data.contentType ?? current.contentType,
    };
  }

  const setFields: Record<string, unknown> = {
    name,
    enabled: data.enabled ?? current.enabled,
    startsAt,
    endsAt,
    priority: normalizePriority(data.priority ?? current.priority),
    presentation,
  };

  if (mediaPatch) {
    setFields.assetKey = mediaPatch.assetKey;
    setFields.mediaType = mediaPatch.mediaType;
    setFields.contentType = mediaPatch.contentType;
  }

  const saved = await AnimatedHeroModel.findOneAndUpdate(
    {id: current.id},
    {$set: setFields},
    {new: true},
  ).lean();

  if (!saved) throw new Error('Animated hero could not be updated');
  return toAdmin(saved as AnimatedHeroRecord);
}

export async function deleteAnimatedHero(id: string): Promise<void> {
  const result = await AnimatedHeroModel.deleteOne({id: normalizeId(id)});
  if (result.deletedCount === 0) throw new Error('Animated hero not found');
}

function normalizeContentType(mediaType: AnimatedHeroMediaType, contentType: string) {
  const normalized = contentType.trim().toLowerCase();
  const rule = getMediaRule(mediaType);

  if (!rule.contentTypes.includes(normalized)) {
    throw new Error(
      `Unsupported content type for ${mediaType}: ${normalized || 'missing'}`,
    );
  }

  return normalized;
}

export async function createAnimationUpload(
  id: string,
  mediaType: AnimatedHeroMediaType,
  contentType: string,
) {
  const item = await findById(id);
  const rule = getMediaRule(mediaType);
  const normalizedContentType = normalizeContentType(mediaType, contentType);
  const extension = rule.extensions[0].replace('.', '');
  const assetKey = buildAnimatedHeroAssetKey(item.id, rule.prefix, extension);

  const uploadUrl = await createAnimatedHeroUploadUrl(
    assetKey,
    normalizedContentType,
  );

  return {
    assetKey,
    uploadUrl,
    publicUrl: publicUrlForAnimatedHeroKey(assetKey),
    mediaType,
    contentType: normalizedContentType,
    maxBytes: rule.maxBytes,
  };
}

export async function commitAnimationUpload(
  id: string,
  mediaType: AnimatedHeroMediaType,
  assetKey: string,
) {
  const normalizedId = normalizeId(id);
  const item = await findById(normalizedId);
  const rule = getMediaRule(mediaType);
  const prefix = `${rule.prefix}/animated-hero/${normalizedId}/`;
  const extension = rule.extensions[0];

  if (!assetKey.startsWith(prefix) || !assetKey.toLowerCase().endsWith(extension)) {
    throw new Error('Invalid animated hero asset key for selected media type');
  }

  const metadata = await assertAnimatedHeroAssetExists(assetKey);
  if (typeof metadata.size === 'number' && metadata.size > rule.maxBytes) {
    throw new Error(
      `Animated hero file is too large. Maximum size is ${Math.round(
        rule.maxBytes / (1024 * 1024),
      )} MB`,
    );
  }

  if (
    metadata.contentType &&
    !rule.contentTypes.includes(metadata.contentType.toLowerCase())
  ) {
    throw new Error('Uploaded asset has an unsupported content type');
  }

  if (mediaType === 'png') {
    const png = await assertStaticPngAnimatedHeroAsset(assetKey, rule.maxBytes);
    if (png.width < 2 || png.height < 2) {
      throw new Error('PNG hero dimensions are invalid');
    }
    const ratio = png.width / png.height;
    if (!Number.isFinite(ratio) || ratio <= 0.5 || ratio > 10) {
      throw new Error('PNG hero aspect ratio must be between 0.5:1 and 10:1');
    }
  }

  const saved = await AnimatedHeroModel.findOneAndUpdate(
    {id: normalizedId},
    {
      $set: {
        assetKey,
        mediaType,
        contentType: metadata.contentType || undefined,
      },
    },
    {new: true},
  ).lean();

  if (!saved) throw new Error(`Animated hero ${item.id} could not be updated`);
  return toAdmin(saved as AnimatedHeroRecord);
}
