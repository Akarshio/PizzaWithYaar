import type {AnimatedHeroMediaType, AnimatedHeroPresentation} from './animatedHeroApi';


const MEDIA_TYPES = ['lottie-json', 'dotlottie', 'gif', 'png', 'mp4'] as const;

export interface AnimatedHeroJsonDocument {
  heroId: string;
  name: string;
  enabled: boolean;
  start: string | null;
  end: string | null;
  priority: number;
  mediaType: AnimatedHeroMediaType;
  presentation: AnimatedHeroPresentation;
}

const HEX_RE = /^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/;
const VISUAL_STATE_KEYS = ['lightHero', 'darkHero', 'lightNoHero', 'darkNoHero'] as const;
const SURFACE_MODES = ['transparent', 'glass', 'solid', 'gradient'] as const;
const FONT_WEIGHTS = ['normal', 'bold', '100', '200', '300', '400', '500', '600', '700', '800', '900'] as const;
const ICONS = new Set([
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

const LOCKED_LAYOUT_KEYS = new Set([
  'width',
  'height',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'iconSize',
  'fontSize',
  'eyebrowFontSize',
  'titleFontSize',
  'subtitleFontSize',
  'padding',
  'paddingHorizontal',
  'paddingVertical',
  'margin',
  'marginHorizontal',
  'marginVertical',
  'gap',
  'rowGap',
  'columnGap',
  'spacing',
  'buttonHeight',
  'buttonPaddingHorizontal',
  'buttonPaddingVertical',
  'buttonFontSize',
]);

const TOP_LEVEL_KEYS = new Set([
  'background',
  'text',
  'cta',
  'heroAction',
  'header',
  'categories',
  'quickTakeawayParent',
  'quickDelivery',
  'takeaway',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function fail(path: string, message: string): never {
  throw new Error(`JSON ${path}: ${message}`);
}

function assertObject(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) fail(path, 'must be an object');
  return value;
}

function assertKeys(source: Record<string, unknown>, allowed: Set<string>, path: string): void {
  for (const key of Object.keys(source)) {
    if (LOCKED_LAYOUT_KEYS.has(key)) {
      fail(`${path}.${key}`, 'layout dimensions are locked and cannot be configured');
    }
    if (!allowed.has(key)) {
      fail(`${path}.${key}`, 'unsupported field');
    }
  }
}

function assertHex(value: unknown, path: string): void {
  if (value === undefined || value === null || value === '') return;
  if (typeof value !== 'string' || !HEX_RE.test(value)) fail(path, 'must be HEX RRGGBB or RRGGBBAA');
}

function assertNumber(value: unknown, path: string, min: number, max: number): void {
  if (value === undefined || value === null || value === '') return;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    fail(path, `must be a number between ${min} and ${max}`);
  }
}

function assertEnum(value: unknown, path: string, values: readonly string[]): void {
  if (value === undefined || value === null || value === '') return;
  if (typeof value !== 'string' || !values.includes(value)) fail(path, `must be one of: ${values.join(', ')}`);
}

function validateAction(value: unknown, path: string): void {
  const source = assertObject(value, path);
  assertKeys(source, new Set(['type', 'value']), path);
  assertEnum(source.type, `${path}.type`, ['menu', 'category', 'cart', 'orders', 'external-url']);
  if (source.type === 'category' || source.type === 'external-url') {
    if (typeof source.value !== 'string' || !source.value.trim()) fail(`${path}.value`, 'is required for this action type');
    if (source.type === 'external-url' && !/^https:\/\//i.test(source.value.trim())) {
      fail(`${path}.value`, 'external URL must use HTTPS');
    }
  }
}

function validateSurface(value: unknown, path: string): void {
  if (value === undefined || value === null) return;
  const source = assertObject(value, path);
  assertKeys(source, new Set([
    'mode', 'tintColor', 'opacity', 'borderColor', 'borderOpacity', 'borderWidth', 'radius',
    'shadowColor', 'shadowOpacity', 'shadowRadius', 'gradientStartColor', 'gradientEndColor',
    'gradientAngle', 'blurAmount', 'states',
  ]), path);
  assertEnum(source.mode, `${path}.mode`, SURFACE_MODES);
  for (const field of ['tintColor', 'borderColor', 'shadowColor', 'gradientStartColor', 'gradientEndColor']) assertHex(source[field], `${path}.${field}`);
  assertNumber(source.opacity, `${path}.opacity`, 0, 1);
  assertNumber(source.borderOpacity, `${path}.borderOpacity`, 0, 1);
  assertNumber(source.borderWidth, `${path}.borderWidth`, 0, 8);
  assertNumber(source.radius, `${path}.radius`, 0, 48);
  assertNumber(source.shadowOpacity, `${path}.shadowOpacity`, 0, 1);
  assertNumber(source.shadowRadius, `${path}.shadowRadius`, 0, 40);
  assertNumber(source.gradientAngle, `${path}.gradientAngle`, 0, 360);
  assertNumber(source.blurAmount, `${path}.blurAmount`, 0, 100);
  if (source.states !== undefined) {
    const states = assertObject(source.states, `${path}.states`);
    for (const key of Object.keys(states)) {
      if (!VISUAL_STATE_KEYS.includes(key as (typeof VISUAL_STATE_KEYS)[number])) fail(`${path}.states.${key}`, 'unsupported state');
      validateSurface(states[key], `${path}.states.${key}`);
    }
  }
}

function validateBackground(value: unknown): void {
  if (value === undefined || value === null) return;
  const source = assertObject(value, 'background');
  assertKeys(source, new Set(['type', 'color', 'startColor', 'endColor', 'angle', 'borderColor', 'borderWidth', 'radius']), 'background');
  assertEnum(source.type, 'background.type', ['solid', 'gradient']);
  for (const field of ['color', 'startColor', 'endColor', 'borderColor']) assertHex(source[field], `background.${field}`);
  assertNumber(source.angle, 'background.angle', 0, 360);
  assertNumber(source.borderWidth, 'background.borderWidth', 0, 8);
  assertNumber(source.radius, 'background.radius', 0, 40);
}

function validateText(value: unknown): void {
  if (value === undefined || value === null) return;
  const source = assertObject(value, 'text');
  assertKeys(source, new Set([
    'eyebrow', 'title', 'subtitle', 'color', 'eyebrowColor', 'titleColor', 'subtitleColor',
    'fontFamily', 'eyebrowFontWeight', 'titleFontWeight', 'subtitleFontWeight', 'alignment',
  ]), 'text');
  for (const field of ['color', 'eyebrowColor', 'titleColor', 'subtitleColor']) assertHex(source[field], `text.${field}`);
  for (const field of ['eyebrowFontWeight', 'titleFontWeight', 'subtitleFontWeight']) assertEnum(source[field], `text.${field}`, FONT_WEIGHTS);
  assertEnum(source.alignment, 'text.alignment', ['left', 'center', 'right']);
  for (const field of ['eyebrow', 'title', 'subtitle', 'fontFamily']) {
    if (source[field] !== undefined && source[field] !== null && typeof source[field] !== 'string') fail(`text.${field}`, 'must be a string');
  }
}

function validateCategoryItemStyle(value: unknown, path: string): void {
  if (value === undefined || value === null) return;
  const source = assertObject(value, path);
  assertKeys(source, new Set(['iconColor', 'iconOutlineColor', 'labelColor', 'surface']), path);
  for (const field of ['iconColor', 'iconOutlineColor', 'labelColor']) assertHex(source[field], `${path}.${field}`);
  validateSurface(source.surface, `${path}.surface`);
}

function validateCategoryState(value: unknown, path: string): void {
  if (value === undefined || value === null) return;
  const source = assertObject(value, path);
  assertKeys(source, new Set(['iconColor', 'iconOutlineColor', 'labelColor', 'surface', 'iconOverrides', 'selected', 'unselected', 'chipBackgroundColor', 'chipBorderColor']), path);
  for (const field of ['iconColor', 'iconOutlineColor', 'labelColor', 'chipBackgroundColor', 'chipBorderColor']) assertHex(source[field], `${path}.${field}`);
  validateSurface(source.surface, `${path}.surface`);
  if (source.iconOverrides !== undefined) validateIconOverrides(source.iconOverrides, `${path}.iconOverrides`);
  validateCategoryItemStyle(source.selected, `${path}.selected`);
  validateCategoryItemStyle(source.unselected, `${path}.unselected`);
}

function validateIconOverrides(value: unknown, path: string): void {
  if (value === undefined || value === null) return;
  if (!Array.isArray(value)) fail(path, 'must be an array');
  value.forEach((entry, index) => {
    const source = assertObject(entry, `${path}[${index}]`);
    assertKeys(source, new Set(['key', 'icon']), `${path}[${index}]`);
    if (typeof source.key !== 'string' || !source.key.trim()) fail(`${path}[${index}].key`, 'is required');
    if (typeof source.icon !== 'string' || !ICONS.has(source.icon)) fail(`${path}[${index}].icon`, 'is not an allowed icon');
  });
}

function validateCategories(value: unknown): void {
  if (value === undefined || value === null) return;
  const source = assertObject(value, 'categories');
  assertKeys(source, new Set(['labelColor', 'iconColor', 'chipBackgroundColor', 'chipBorderColor', 'iconOverrides', 'states']), 'categories');
  for (const field of ['labelColor', 'iconColor', 'chipBackgroundColor', 'chipBorderColor']) assertHex(source[field], `categories.${field}`);
  validateIconOverrides(source.iconOverrides, 'categories.iconOverrides');
  if (source.states !== undefined) {
    const states = assertObject(source.states, 'categories.states');
    for (const key of Object.keys(states)) {
      if (!VISUAL_STATE_KEYS.includes(key as (typeof VISUAL_STATE_KEYS)[number])) fail(`categories.states.${key}`, 'unsupported state');
      validateCategoryState(states[key], `categories.states.${key}`);
    }
  }
}

function validateHeader(value: unknown): void {
  if (value === undefined || value === null) return;
  const source = assertObject(value, 'header');
  assertKeys(source, new Set(['labelColor', 'textColor', 'metaColor', 'iconColor', 'cartBackgroundColor', 'cartBorderColor', 'cartSurface', 'states']), 'header');
  for (const field of ['labelColor', 'textColor', 'metaColor', 'iconColor', 'cartBackgroundColor', 'cartBorderColor']) assertHex(source[field], `header.${field}`);
  validateSurface(source.cartSurface, 'header.cartSurface');
  if (source.states !== undefined) {
    const states = assertObject(source.states, 'header.states');
    for (const key of Object.keys(states)) {
      if (!VISUAL_STATE_KEYS.includes(key as (typeof VISUAL_STATE_KEYS)[number])) fail(`header.states.${key}`, 'unsupported state');
      const state = assertObject(states[key], `header.states.${key}`);
      assertKeys(state, new Set(['labelColor', 'textColor', 'metaColor', 'iconColor', 'cartBackgroundColor', 'cartBorderColor', 'cartSurface']), `header.states.${key}`);
      for (const field of ['labelColor', 'textColor', 'metaColor', 'iconColor', 'cartBackgroundColor', 'cartBorderColor']) assertHex(state[field], `header.states.${key}.${field}`);
      validateSurface(state.cartSurface, `header.states.${key}.cartSurface`);
    }
  }
}

function validateVisualConfig(value: unknown, path: string): void {
  if (value === undefined || value === null) return;
  const source = assertObject(value, path);
  assertKeys(source, new Set([
    'surface', 'backgroundColor', 'activeBackgroundColor', 'textColor', 'activeTextColor',
    'iconColor', 'activeIconColor', 'iconBackgroundColor', 'activeIconBackgroundColor', 'icon',
    'borderColor', 'activeBorderColor', 'radius', 'backgroundType', 'gradientStartColor',
    'gradientEndColor', 'gradientAngle', 'activeGradientStartColor', 'activeGradientEndColor',
    'activeGradientAngle', 'buttonText', 'buttonBackgroundColor', 'buttonTextColor',
    'buttonBorderColor', 'buttonBorderWidth', 'buttonRadius', 'states',
  ]), path);
  validateSurface(source.surface, `${path}.surface`);
  for (const field of ['backgroundColor', 'activeBackgroundColor', 'textColor', 'activeTextColor', 'iconColor', 'activeIconColor', 'iconBackgroundColor', 'activeIconBackgroundColor', 'borderColor', 'activeBorderColor', 'gradientStartColor', 'gradientEndColor', 'activeGradientStartColor', 'activeGradientEndColor', 'buttonBackgroundColor', 'buttonTextColor', 'buttonBorderColor']) assertHex(source[field], `${path}.${field}`);
  if (source.icon !== undefined && (typeof source.icon !== 'string' || !ICONS.has(source.icon))) fail(`${path}.icon`, 'is not an allowed icon');
  assertNumber(source.radius, `${path}.radius`, 0, 40);
  assertEnum(source.backgroundType, `${path}.backgroundType`, ['solid', 'gradient']);
  assertNumber(source.gradientAngle, `${path}.gradientAngle`, 0, 360);
  assertNumber(source.activeGradientAngle, `${path}.activeGradientAngle`, 0, 360);
  assertNumber(source.buttonBorderWidth, `${path}.buttonBorderWidth`, 0, 8);
  assertNumber(source.buttonRadius, `${path}.buttonRadius`, 0, 40);
  for (const field of ['buttonText']) if (source[field] !== undefined && source[field] !== null && typeof source[field] !== 'string') fail(`${path}.${field}`, 'must be a string');
  if (source.states !== undefined) {
    const states = assertObject(source.states, `${path}.states`);
    for (const key of Object.keys(states)) {
      if (!VISUAL_STATE_KEYS.includes(key as (typeof VISUAL_STATE_KEYS)[number])) fail(`${path}.states.${key}`, 'unsupported state');
      validateVisualConfig(states[key], `${path}.states.${key}`);
    }
  }
}

function validateCta(value: unknown): void {
  if (value === undefined || value === null) return;
  const source = assertObject(value, 'cta');
  assertKeys(source, new Set(['enabled']), 'cta');
  if (source.enabled !== undefined && source.enabled !== false) fail('cta.enabled', 'native CTA must remain disabled');
}

export function validateAnimatedHeroPresentationJson(value: unknown): AnimatedHeroPresentation {
  const source = assertObject(value, 'root');
  assertKeys(source, TOP_LEVEL_KEYS, 'root');
  validateBackground(source.background);
  validateText(source.text);
  validateCta(source.cta);
  if (source.heroAction !== undefined) validateAction(source.heroAction, 'heroAction');
  validateHeader(source.header);
  validateCategories(source.categories);
  validateSurface(source.quickTakeawayParent, 'quickTakeawayParent');
  validateVisualConfig(source.quickDelivery, 'quickDelivery');
  validateVisualConfig(source.takeaway, 'takeaway');
  return source as AnimatedHeroPresentation;
}


function validateOptionalDate(value: unknown, path: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !value.trim()) fail(path, 'must be an ISO date string or null');
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) fail(path, 'must be a valid date');
  return date.toISOString();
}

function validateCompleteJsonDocument(value: unknown): AnimatedHeroJsonDocument {
  const source = assertObject(value, 'root');
  assertKeys(
    source,
    new Set(['heroId', 'name', 'enabled', 'start', 'end', 'priority', 'mediaType', 'presentation']),
    'root',
  );

  if (typeof source.heroId !== 'string' || !source.heroId.trim()) {
    fail('heroId', 'is required');
  }
  if (source.heroId.trim().length > 120) fail('heroId', 'is too long');
  if (typeof source.name !== 'string' || !source.name.trim()) fail('name', 'is required');
  if (source.name.trim().length > 200) fail('name', 'is too long');
  if (typeof source.enabled !== 'boolean') fail('enabled', 'must be boolean');
  const start = validateOptionalDate(source.start, 'start');
  const end = validateOptionalDate(source.end, 'end');
  if (start && end && new Date(start).getTime() > new Date(end).getTime()) {
    fail('start', 'must be before or equal to end');
  }
  assertNumber(source.priority, 'priority', Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  if (typeof source.mediaType !== 'string' || !MEDIA_TYPES.includes(source.mediaType as (typeof MEDIA_TYPES)[number])) {
    fail('mediaType', `must be one of: ${MEDIA_TYPES.join(', ')}`);
  }
  const presentation = validateAnimatedHeroPresentationJson(source.presentation);

  return {
    heroId: source.heroId.trim(),
    name: source.name.trim(),
    enabled: source.enabled,
    start,
    end,
    priority: source.priority as number,
    mediaType: source.mediaType as AnimatedHeroMediaType,
    presentation,
  };
}

export function parseAnimatedHeroJson(text: string): AnimatedHeroJsonDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`Invalid JSON: ${error instanceof Error ? error.message : 'parse failed'}`);
  }
  return validateCompleteJsonDocument(parsed);
}

export function exportAnimatedHeroJson(document: AnimatedHeroJsonDocument): string {
  const safe = validateCompleteJsonDocument(JSON.parse(JSON.stringify(document)) as unknown);
  return `${JSON.stringify(safe, null, 2)}\n`;
}

export function createAnimatedHeroJsonTemplate(): string {
  return `${JSON.stringify(
    {
      heroId: 'home-hero-01',
      name: 'New Home Hero',
      enabled: true,
      start: null,
      end: null,
      priority: 0,
      mediaType: 'gif',
      presentation: {
        background: {type: 'solid', color: '#241215'},
        text: {alignment: 'left'},
        heroAction: {type: 'menu'},
        cta: {enabled: false},
      },
    } satisfies AnimatedHeroJsonDocument,
    null,
    2,
  )}\n`;
}

export function parseAnimatedHeroPresentationJson(text: string): AnimatedHeroPresentation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`Invalid JSON: ${error instanceof Error ? error.message : 'parse failed'}`);
  }
  return validateAnimatedHeroPresentationJson(parsed);
}

export function exportAnimatedHeroPresentationJson(presentation: AnimatedHeroPresentation): string {
  const safe = JSON.parse(JSON.stringify(presentation)) as unknown;
  // The presentation types no longer expose dimension fields; this final
  // validation is intentionally performed before export as an extra guard.
  validateAnimatedHeroPresentationJson(safe);
  return `${JSON.stringify(safe, null, 2)}\n`;
}
