import AnimatedHeroAreaConfigModel from './animated-hero-area-config.model.js';
import AnimatedHeroModel, {
  ANIMATED_HERO_MEDIA_TYPES,
  type AnimatedHeroMediaType,
  type AnimatedHeroRecord,
} from './animated-hero.model.js';
import type {
  AnimatedHeroAction,
  AnimatedHeroAnimationAreaConfig,
  AnimatedHeroAnimationAreaBackground,
  AnimatedHeroAnimationAreaBackgroundMediaType,
  AnimatedHeroBackground,
  AnimatedHeroCategoryConfig,
  AnimatedHeroHeaderConfig,
  AnimatedHeroDistancePillConfig,
  AnimatedHeroCartCardConfig,
  AnimatedHeroPresentation,
  AnimatedHeroSurfaceConfig,
  AnimatedHeroSurfaceStateConfig,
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
    ? 'transparent'
    : source.mode === 'transparent' || source.mode === 'solid' || source.mode === 'gradient'
      ? source.mode
      : (() => { throw new Error(`${fieldName}.mode must be transparent, solid or gradient; Backdrop blur is not supported`); })();
  return {
    mode,
    tintColor: optionalHex(source.tintColor, `${fieldName}.tintColor`),
    opacity: optionalNumber(source.opacity, `${fieldName}.opacity`, 0, 1),
    gradientStartColor: optionalHex(source.gradientStartColor, `${fieldName}.gradientStartColor`),
    gradientEndColor: optionalHex(source.gradientEndColor, `${fieldName}.gradientEndColor`),
    gradientAngle: optionalNumber(source.gradientAngle, `${fieldName}.gradientAngle`, 0, 360),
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

function normalizeCategoryStateConfig(value: unknown, fieldName: string) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object') throw new Error(`${fieldName} must be an object`);
  const source = value as Record<string, unknown>;
  return {
    iconOutlineColor: optionalHex(source.iconOutlineColor, `${fieldName}.iconOutlineColor`),
    labelColor: optionalHex(source.labelColor, `${fieldName}.labelColor`),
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
      textColor: optionalHex(item.textColor, `${fieldName}.${key}.textColor`),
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
  'quickTakeawayParent', 'distancePill', 'cartCard', 'animationArea',
]);
const ANIMATION_AREA_ALLOWED_KEYS = new Set(['fixedAspectRatio', 'foregroundMaxWidth', 'background']);
const ANIMATION_AREA_BACKGROUND_ALLOWED_KEYS = new Set(['type', 'color', 'startColor', 'endColor', 'angle', 'assetUrl']);
const ANIMATION_AREA_BACKGROUND_MEDIA_TYPES = ['png', 'webp', 'gif', 'lottie-json', 'dotlottie'] as const;
const BACKGROUND_ALLOWED_KEYS = new Set([
  'type', 'color', 'startColor', 'endColor', 'angle', 'borderColor', 'borderWidth', 'radius',
]);
const TEXT_ALLOWED_KEYS = new Set([
  'eyebrow', 'title', 'subtitle', 'color', 'eyebrowColor', 'titleColor', 'subtitleColor',
  'fontFamily', 'eyebrowFontWeight', 'titleFontWeight', 'subtitleFontWeight', 'alignment',
]);
const CTA_ALLOWED_KEYS = new Set(['enabled', 'text', 'action']);
const ACTION_ALLOWED_KEYS = new Set(['type', 'value']);
const HEADER_ALLOWED_KEYS = new Set(['textColor', 'states']);
const CATEGORY_ALLOWED_KEYS = new Set(['labelColor', 'iconOutlineColor', 'states']);
const CATEGORY_STATE_ALLOWED_KEYS = new Set(['iconOutlineColor', 'labelColor']);
const VISUAL_STATE_KEYS = ['lightHero', 'darkHero', 'lightNoHero', 'darkNoHero'] as const;
const DISTANCE_PILL_ALLOWED_KEYS = new Set(['backgroundColor', 'textColor']);
const CART_CARD_ALLOWED_KEYS = new Set(['backgroundColor', 'textColor', 'iconColor', 'iconOutlineColor']);

const SURFACE_ALLOWED_KEYS = new Set([
  'mode', 'tintColor', 'opacity', 'gradientStartColor', 'gradientEndColor', 'gradientAngle', 'states',
]);

function assertKnownKeys(value: unknown, allowed: Set<string>, path: string): void {
  if (value === undefined || value === null) return;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${path} must be an object`);
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (!allowed.has(key)) throw new Error(`${path}.${key} is not allowed`);
  }
}

function assertHex(value: unknown, path: string): void {
  if (value === undefined || value === null || value === '') return;
  if (!isHex(value)) throw new Error(`${path} must be a valid HEX color`);
}

function assertEnum(value: unknown, path: string, allowed: readonly string[]): void {
  if (value === undefined || value === null || value === '') return;
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new Error(`${path} must be one of: ${allowed.join(', ')}`);
  }
}

function assertHttpsUrl(value: unknown, path: string, maxLength = 1000): void {
  if (value === undefined || value === null || value === '') return;
  if (typeof value !== 'string' || value.trim().length > maxLength) {
    throw new Error(`${path} must be an HTTPS URL of ${maxLength} characters or fewer`);
  }
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:') throw new Error('protocol');
  } catch {
    throw new Error(`${path} must use HTTPS`);
  }
}

function assertNumber(value: unknown, path: string, min: number, max: number): void {
  if (value === undefined || value === null || value === '') return;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new Error(`${path} must be between ${min} and ${max}`);
  }
}

function validateAnimationAreaBackgroundShape(value: unknown): void {
  if (value === undefined || value === null) return;
  assertKnownKeys(value, ANIMATION_AREA_BACKGROUND_ALLOWED_KEYS, 'presentation.animationArea.background');
  const background = value as Record<string, unknown>;
  assertEnum(
    background.type,
    'presentation.animationArea.background.type',
    ['solid', 'gradient', ...ANIMATION_AREA_BACKGROUND_MEDIA_TYPES],
  );

  const type = background.type as string | undefined;
  const mediaType = ANIMATION_AREA_BACKGROUND_MEDIA_TYPES.includes(
    type as (typeof ANIMATION_AREA_BACKGROUND_MEDIA_TYPES)[number],
  );

  if (mediaType) {
    for (const field of ['color', 'startColor', 'endColor', 'angle']) {
      if (background[field] !== undefined && background[field] !== null && background[field] !== '') {
        throw new Error(`presentation.animationArea.background.${field} is only valid for solid or gradient backgrounds`);
      }
    }
    if (typeof background.assetUrl !== 'string' || !background.assetUrl.trim()) {
      throw new Error('presentation.animationArea.background.assetUrl is required for media backgrounds');
    }
    assertHttpsUrl(background.assetUrl, 'presentation.animationArea.background.assetUrl');
    return;
  }

  if (background.assetUrl !== undefined && background.assetUrl !== null && background.assetUrl !== '') {
    throw new Error('presentation.animationArea.background.assetUrl is only allowed for media backgrounds');
  }
  for (const field of ['color', 'startColor', 'endColor']) {
    assertHex(background[field], `presentation.animationArea.background.${field}`);
  }
  assertNumber(background.angle, 'presentation.animationArea.background.angle', 0, 360);
}

function validateSurfaceShape(value: unknown, path: string): void {
  if (value === undefined || value === null) return;
  assertKnownKeys(value, SURFACE_ALLOWED_KEYS, path);
  const surface = value as Record<string, unknown>;
  if (surface.mode === 'glass') throw new Error(`${path}.mode=glass is not supported; Backdrop blur has been removed from Animation Area`);
  assertEnum(surface.mode, `${path}.mode`, ['transparent', 'solid', 'gradient']);
  for (const field of ['tintColor', 'gradientStartColor', 'gradientEndColor']) assertHex(surface[field], `${path}.${field}`);
  assertNumber(surface.opacity, `${path}.opacity`, 0, 1);
  assertNumber(surface.gradientAngle, `${path}.gradientAngle`, 0, 360);
  if (surface.states !== undefined) {
    const states = surface.states as Record<string, unknown>;
    assertKnownKeys(states, new Set(VISUAL_STATE_KEYS), `${path}.states`);
    for (const key of VISUAL_STATE_KEYS) validateSurfaceShape(states[key], `${path}.states.${key}`);
  }
}

export function assertPresentationShape(value: unknown): void {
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
    if (cta.text !== undefined && cta.text !== null && typeof cta.text !== 'string') {
      throw new Error('presentation.cta.text must be a string');
    }
    if (typeof cta.text === 'string' && cta.text.trim().length > 80) {
      throw new Error('presentation.cta.text must be 80 characters or fewer');
    }
    if (cta.action !== undefined) assertKnownKeys(cta.action, ACTION_ALLOWED_KEYS, 'presentation.cta.action');
  }

  const validateActionShape = (action: unknown, path: string) => {
    if (action === undefined) return;
    assertKnownKeys(action, ACTION_ALLOWED_KEYS, path);
  };
  validateActionShape(source.heroAction, 'presentation.heroAction');


  if (source.header !== undefined) {
    assertKnownKeys(source.header, HEADER_ALLOWED_KEYS, 'presentation.header');
    const header = source.header as Record<string, unknown>;
    assertHex(header.textColor, 'presentation.header.textColor');
    if (header.states !== undefined) {
      assertKnownKeys(header.states, new Set(VISUAL_STATE_KEYS), 'presentation.header.states');
      const states = header.states as Record<string, unknown>;
      for (const key of VISUAL_STATE_KEYS) {
        const item = states[key];
        if (item === undefined) continue;
        assertKnownKeys(item, HEADER_ALLOWED_KEYS, `presentation.header.states.${key}`);
        assertHex((item as Record<string, unknown>).textColor, `presentation.header.states.${key}.textColor`);
      }
    }
  }

  if (source.categories !== undefined) {
    assertKnownKeys(source.categories, CATEGORY_ALLOWED_KEYS, 'presentation.categories');
    const categories = source.categories as Record<string, unknown>;
    assertHex(categories.labelColor, 'presentation.categories.labelColor');
    assertHex(categories.iconOutlineColor, 'presentation.categories.iconOutlineColor');
    if (categories.states !== undefined) {
      assertKnownKeys(categories.states, new Set(VISUAL_STATE_KEYS), 'presentation.categories.states');
      const states = categories.states as Record<string, unknown>;
      for (const key of VISUAL_STATE_KEYS) {
        const item = states[key];
        if (item === undefined) continue;
        assertKnownKeys(item, CATEGORY_STATE_ALLOWED_KEYS, `presentation.categories.states.${key}`);
        const state = item as Record<string, unknown>;
        assertHex(state.labelColor, `presentation.categories.states.${key}.labelColor`);
        assertHex(state.iconOutlineColor, `presentation.categories.states.${key}.iconOutlineColor`);
      }
    }
  }

  if (source.distancePill !== undefined) {
    assertKnownKeys(source.distancePill, DISTANCE_PILL_ALLOWED_KEYS, 'presentation.distancePill');
    const distancePill = source.distancePill as Record<string, unknown>;
    assertHex(distancePill.backgroundColor, 'presentation.distancePill.backgroundColor');
    assertHex(distancePill.textColor, 'presentation.distancePill.textColor');
  }

  if (source.cartCard !== undefined) {
    assertKnownKeys(source.cartCard, CART_CARD_ALLOWED_KEYS, 'presentation.cartCard');
    const cartCard = source.cartCard as Record<string, unknown>;
    for (const field of ['backgroundColor', 'textColor', 'iconColor', 'iconOutlineColor']) {
      assertHex(cartCard[field], `presentation.cartCard.${field}`);
    }
  }

  if (source.animationArea !== undefined) {
    assertKnownKeys(source.animationArea, ANIMATION_AREA_ALLOWED_KEYS, 'presentation.animationArea');
    const animationArea = source.animationArea as Record<string, unknown>;
    assertNumber(animationArea.fixedAspectRatio, 'presentation.animationArea.fixedAspectRatio', 1, 5);
    assertNumber(animationArea.foregroundMaxWidth, 'presentation.animationArea.foregroundMaxWidth', 200, 2000);
    validateAnimationAreaBackgroundShape(animationArea.background);
  }

  validateSurfaceShape(source.quickTakeawayParent, 'presentation.quickTakeawayParent');
}

function normalizeAnimationAreaBackground(value: unknown): AnimatedHeroAnimationAreaBackground | undefined {
  if (value === undefined || value === null) return undefined;
  const source = value as Record<string, unknown>;
  const type = source.type === 'gradient'
    ? 'gradient'
    : ['png', 'webp', 'gif', 'lottie-json', 'dotlottie'].includes(String(source.type))
      ? String(source.type) as AnimatedHeroAnimationAreaBackgroundMediaType
      : 'solid';
  const isMedia = ['png', 'webp', 'gif', 'lottie-json', 'dotlottie'].includes(type);
  return {
    type,
    color: isMedia ? undefined : optionalHex(source.color, 'animationArea.background.color'),
    startColor: isMedia ? undefined : optionalHex(source.startColor, 'animationArea.background.startColor'),
    endColor: isMedia ? undefined : optionalHex(source.endColor, 'animationArea.background.endColor'),
    angle: isMedia ? undefined : optionalNumber(source.angle, 'animationArea.background.angle', 0, 360),
    assetUrl: isMedia ? optionalString(source.assetUrl, 'animationArea.background.assetUrl', 1000) : undefined,
  };
}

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
        text: optionalString(ctaSource.text, 'cta.text', 80),
        action: normalizeAction(ctaSource.action),
      }
    : undefined;

  const header: AnimatedHeroHeaderConfig | undefined = source.header
    ? {
        textColor: optionalHex(headerSource.textColor, 'header.textColor'),
        states: normalizeHeaderStateMap(headerSource.states, 'header.states'),
      }
    : undefined;

  const categories: AnimatedHeroCategoryConfig | undefined = source.categories
    ? {
        labelColor: optionalHex(categoriesSource.labelColor, 'categories.labelColor'),
        iconOutlineColor: optionalHex(categoriesSource.iconOutlineColor, 'categories.iconOutlineColor'),
        states: normalizeStateMap(categoriesSource.states, 'categories.states'),
      }
    : undefined;

  const distancePillSource = (source.distancePill ?? {}) as Record<string, unknown>;
  const distancePill: AnimatedHeroDistancePillConfig | undefined = source.distancePill
    ? {
        backgroundColor: optionalHex(distancePillSource.backgroundColor, 'distancePill.backgroundColor'),
        textColor: optionalHex(distancePillSource.textColor, 'distancePill.textColor'),
      }
    : undefined;

  const cartCardSource = (source.cartCard ?? {}) as Record<string, unknown>;
  const cartCard: AnimatedHeroCartCardConfig | undefined = source.cartCard
    ? {
        backgroundColor: optionalHex(cartCardSource.backgroundColor, 'cartCard.backgroundColor'),
        textColor: optionalHex(cartCardSource.textColor, 'cartCard.textColor'),
        iconColor: optionalHex(cartCardSource.iconColor, 'cartCard.iconColor'),
        iconOutlineColor: optionalHex(cartCardSource.iconOutlineColor, 'cartCard.iconOutlineColor'),
      }
    : undefined;

  const animationAreaSource = (source.animationArea ?? {}) as Record<string, unknown>;
  const animationArea: AnimatedHeroAnimationAreaConfig | undefined = source.animationArea
    ? {
        fixedAspectRatio: optionalNumber(animationAreaSource.fixedAspectRatio, 'animationArea.fixedAspectRatio', 1, 5),
        foregroundMaxWidth: optionalNumber(animationAreaSource.foregroundMaxWidth, 'animationArea.foregroundMaxWidth', 200, 2000),
        background: normalizeAnimationAreaBackground(animationAreaSource.background),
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
    distancePill,
    cartCard,
    animationArea,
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

const ANIMATION_AREA_BACKGROUND_PNG_MAX_BYTES = 8 * 1024 * 1024;
const ANIMATION_AREA_BACKGROUND_PNG_PREFIX = 'png/animated-hero/area-config/';

export async function createAnimationAreaBackgroundUpload(contentType: string) {
  const normalizedContentType = contentType.trim().toLowerCase();
  if (normalizedContentType !== 'image/png') {
    throw new Error('Animation Area background upload must be a static PNG');
  }

  const assetKey = buildAnimatedHeroAssetKey('area-config', 'png', 'png');
  const uploadUrl = await createAnimatedHeroUploadUrl(assetKey, normalizedContentType);

  return {
    assetKey,
    uploadUrl,
    publicUrl: publicUrlForAnimatedHeroKey(assetKey),
    contentType: normalizedContentType,
    maxBytes: ANIMATION_AREA_BACKGROUND_PNG_MAX_BYTES,
  };
}

export async function commitAnimationAreaBackgroundUpload(assetKey: string) {
  const normalizedAssetKey = assetKey.trim();
  if (!normalizedAssetKey.startsWith(ANIMATION_AREA_BACKGROUND_PNG_PREFIX) || !normalizedAssetKey.toLowerCase().endsWith('.png')) {
    throw new Error('Invalid Animation Area background asset key');
  }

  await assertStaticPngAnimatedHeroAsset(
    normalizedAssetKey,
    ANIMATION_AREA_BACKGROUND_PNG_MAX_BYTES,
  );

  const current = await AnimatedHeroAreaConfigModel.findOne({key: 'default'}).lean();
  const currentPresentation = (current?.presentation ?? {}) as AnimatedHeroPresentation;
  const presentation: AnimatedHeroPresentation = {
    ...currentPresentation,
    animationArea: {
      ...(currentPresentation.animationArea ?? {}),
      background: {
        type: 'png',
        assetUrl: publicUrlForAnimatedHeroKey(normalizedAssetKey),
      },
    },
  };

  return updateAnimatedHeroAreaConfig(presentation);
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
