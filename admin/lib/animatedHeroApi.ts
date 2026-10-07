export const API_BASE_URL = '/api/backend';

const ADMIN_SESSION_STORAGE_KEY = 'pwy_admin_session';

const getAdminSessionHeaders = (): Record<string, string> => {
  if (typeof window === 'undefined') return {};

  const sessionId = window.sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY);
  return sessionId ? {'X-Admin-Session': sessionId} : {};
};

const parseJson = async (response: Response) => {
  const contentType = response.headers.get('content-type') ?? '';

  if (contentType.includes('application/json')) {
    return response.json();
  }

  const text = await response.text();
  return {
    success: false,
    message: text || `Request failed with status ${response.status}`,
  };
};

const requireSuccess = (result: unknown, fallbackMessage: string) => {
  const data = result as {success?: boolean; message?: string} | null;
  if (!data?.success) {
    throw new Error(data?.message ?? fallbackMessage);
  }
  return data as {success: true; data?: unknown};
};

export type AnimatedHeroMediaType =
  | 'lottie-json'
  | 'dotlottie'
  | 'gif'
  | 'png'
  | 'mp4';

export type AnimatedHeroFontWeight =
  | 'normal'
  | 'bold'
  | '100'
  | '200'
  | '300'
  | '400'
  | '500'
  | '600'
  | '700'
  | '800'
  | '900';

export type AnimatedHeroAction =
  | {type: 'menu'}
  | {type: 'category'; value: string}
  | {type: 'cart'}
  | {type: 'orders'}
  | {type: 'external-url'; value: string};

export type AnimatedHeroVisualStateKey =
  | 'lightHero'
  | 'darkHero'
  | 'lightNoHero'
  | 'darkNoHero';

export interface AnimatedHeroSurfaceStateConfig {
  mode?: 'transparent' | 'glass' | 'solid' | 'gradient';
  tintColor?: string;
  opacity?: number;
  borderColor?: string;
  borderOpacity?: number;
  borderWidth?: number;
  radius?: number;
  shadowColor?: string;
  shadowOpacity?: number;
  shadowRadius?: number;
  gradientStartColor?: string;
  gradientEndColor?: string;
  gradientAngle?: number;
  /** Backdrop blur intensity for glass surfaces. */
  blurAmount?: number;
}

export interface AnimatedHeroSurfaceConfig extends AnimatedHeroSurfaceStateConfig {
  states?: Partial<Record<AnimatedHeroVisualStateKey, AnimatedHeroSurfaceStateConfig>>;
}

export interface AnimatedHeroBackground {
  type?: 'solid' | 'gradient';
  color?: string;
  startColor?: string;
  endColor?: string;
  angle?: number;
  borderColor?: string;
  borderWidth?: number;
  radius?: number;
}

export interface AnimatedHeroTextConfig {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  color?: string;
  eyebrowColor?: string;
  titleColor?: string;
  subtitleColor?: string;
  fontFamily?: string;
  eyebrowFontSize?: number;
  eyebrowFontWeight?: AnimatedHeroFontWeight;
  titleFontSize?: number;
  titleFontWeight?: AnimatedHeroFontWeight;
  subtitleFontSize?: number;
  subtitleFontWeight?: AnimatedHeroFontWeight;
  alignment?: 'left' | 'center' | 'right';
}

export interface AnimatedHeroCtaConfig {
  enabled?: boolean;
  text?: string;
  backgroundColor?: string;
  textColor?: string;
  borderColor?: string;
  borderWidth?: number;
  radius?: number;
  height?: number;
  paddingHorizontal?: number;
  paddingVertical?: number;
  fontSize?: number;
  fontWeight?: AnimatedHeroFontWeight;
  action?: AnimatedHeroAction;
}

export interface AnimatedHeroCategoryItemState {
  iconColor?: string;
  iconOutlineColor?: string;
  labelColor?: string;
  surface?: AnimatedHeroSurfaceConfig;
}

export interface AnimatedHeroCategoryStateConfig extends AnimatedHeroCategoryItemState {
  iconSize?: number;
  iconOverrides?: Array<{key: string; icon: string}>;
  chipBackgroundColor?: string;
  chipBorderColor?: string;
  selected?: AnimatedHeroCategoryItemState;
  unselected?: AnimatedHeroCategoryItemState;
}

export interface AnimatedHeroCategoryConfig {
  states?: Partial<Record<AnimatedHeroVisualStateKey, AnimatedHeroCategoryStateConfig>>;
  // Legacy fallback fields remain accepted for backward compatibility.
  labelColor?: string;
  iconColor?: string;
  iconSize?: number;
  chipBackgroundColor?: string;
  chipBorderColor?: string;
  iconOverrides?: Array<{key: string; icon: string}>;
}

export interface AnimatedHeroHeaderConfig {
  labelColor?: string;
  textColor?: string;
  metaColor?: string;
  iconColor?: string;
  cartBackgroundColor?: string;
  cartBorderColor?: string;
  cartSurface?: AnimatedHeroSurfaceConfig;
  states?: Partial<Record<AnimatedHeroVisualStateKey, AnimatedHeroHeaderConfig>>;
}

export interface AnimatedHeroVisualStateConfig {
  surface?: AnimatedHeroSurfaceConfig;
  backgroundColor?: string;
  activeBackgroundColor?: string;
  textColor?: string;
  activeTextColor?: string;
  iconColor?: string;
  activeIconColor?: string;
  iconBackgroundColor?: string;
  activeIconBackgroundColor?: string;
  icon?: string;
  iconSize?: number;
  borderColor?: string;
  activeBorderColor?: string;
  radius?: number;
  backgroundType?: 'solid' | 'gradient';
  gradientStartColor?: string;
  gradientEndColor?: string;
  gradientAngle?: number;
  activeGradientStartColor?: string;
  activeGradientEndColor?: string;
  activeGradientAngle?: number;
  buttonText?: string;
  buttonBackgroundColor?: string;
  buttonTextColor?: string;
  buttonBorderColor?: string;
  buttonBorderWidth?: number;
  buttonRadius?: number;
}

export interface AnimatedHeroVisualConfig extends AnimatedHeroVisualStateConfig {
  states?: Partial<Record<AnimatedHeroVisualStateKey, AnimatedHeroVisualStateConfig>>;
}

export interface AnimatedHeroPresentation {
  background?: AnimatedHeroBackground;
  text?: AnimatedHeroTextConfig;
  // CTA remains disabled for this animation-area implementation.
  cta?: AnimatedHeroCtaConfig;
  // Whole-hero interaction is independent from the visual CTA.
  heroAction?: AnimatedHeroAction;
  header?: AnimatedHeroHeaderConfig;
  categories?: AnimatedHeroCategoryConfig;
  quickTakeawayParent?: AnimatedHeroSurfaceConfig;
  quickDelivery?: AnimatedHeroVisualConfig;
  takeaway?: AnimatedHeroVisualConfig;
}

export interface AnimatedHero {
  id: string;
  name: string;
  enabled: boolean;
  active: boolean;
  mediaType: AnimatedHeroMediaType;
  mediaUrl: string;
  assetKey: string;
  contentType?: string;
  startsAt?: string;
  endsAt?: string;
  priority: number;
  updatedAt?: string;
  presentation?: AnimatedHeroPresentation;
}

export interface AnimatedHeroInput {
  id: string;
  name: string;
  enabled: boolean;
  startsAt?: string;
  endsAt?: string;
  priority?: number;
  presentation?: AnimatedHeroPresentation;
}

export interface AnimatedHeroUpdateInput {
  name?: string;
  enabled?: boolean;
  startsAt?: string;
  endsAt?: string;
  priority?: number;
  presentation?: AnimatedHeroPresentation;
  assetKey?: string;
  mediaType?: AnimatedHeroMediaType;
  contentType?: string;
}

export interface AnimatedHeroUpload {
  assetKey: string;
  uploadUrl: string;
  publicUrl: string;
  mediaType: AnimatedHeroMediaType;
  contentType: string;
  maxBytes: number;
}

export const getAnimatedHeroes = async (): Promise<AnimatedHero[]> => {
  const response = await fetch(`${API_BASE_URL}/api/admin/animated-hero`, {
    method: 'GET',
    headers: getAdminSessionHeaders(),
    cache: 'no-store',
  });
  const result = requireSuccess(
    await parseJson(response),
    'Failed to fetch animated heroes',
  );

  if (!Array.isArray(result.data)) {
    throw new Error('Invalid animated hero response');
  }
  return result.data as AnimatedHero[];
};

export const createAnimatedHero = async (
  data: AnimatedHeroInput,
): Promise<AnimatedHero> => {
  const response = await fetch(`${API_BASE_URL}/api/admin/animated-hero`, {
    method: 'POST',
    headers: {
      ...getAdminSessionHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
    cache: 'no-store',
  });
  const result = requireSuccess(
    await parseJson(response),
    'Failed to create animated hero',
  );
  return result.data as AnimatedHero;
};

export const updateAnimatedHero = async (
  id: string,
  data: AnimatedHeroUpdateInput,
): Promise<AnimatedHero> => {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/animated-hero/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: {
        ...getAdminSessionHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
      cache: 'no-store',
    },
  );
  const result = requireSuccess(
    await parseJson(response),
    'Failed to update animated hero',
  );
  return result.data as AnimatedHero;
};

export const deleteAnimatedHero = async (id: string): Promise<void> => {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/animated-hero/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      headers: getAdminSessionHeaders(),
      cache: 'no-store',
    },
  );
  requireSuccess(
    await parseJson(response),
    'Failed to delete animated hero',
  );
};

export const createAnimatedHeroUpload = async (
  id: string,
  mediaType: AnimatedHeroMediaType,
  contentType: string,
): Promise<AnimatedHeroUpload> => {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/animated-hero/${encodeURIComponent(id)}/animation/presign`,
    {
      method: 'POST',
      headers: {
        ...getAdminSessionHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({mediaType, contentType}),
      cache: 'no-store',
    },
  );
  const result = requireSuccess(
    await parseJson(response),
    'Failed to create animation upload URL',
  );
  return result.data as AnimatedHeroUpload;
};

export const commitAnimatedHeroUpload = async (
  id: string,
  mediaType: AnimatedHeroMediaType,
  assetKey: string,
): Promise<AnimatedHero> => {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/animated-hero/${encodeURIComponent(id)}/animation/commit`,
    {
      method: 'POST',
      headers: {
        ...getAdminSessionHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({mediaType, assetKey}),
      cache: 'no-store',
    },
  );
  const result = requireSuccess(
    await parseJson(response),
    'Failed to save animated hero media',
  );
  return result.data as AnimatedHero;
};

export const getAnimatedHeroAreaConfig = async (): Promise<AnimatedHeroPresentation | null> => {
  const response = await fetch(`${API_BASE_URL}/api/backend/api/admin/animated-hero/area-config`, {
    method: 'GET',
    headers: getAdminSessionHeaders(),
    cache: 'no-store',
  });
  const result = requireSuccess(
    await parseJson(response),
    'Failed to fetch animated hero area config',
  );
  return ((result.data as {presentation?: AnimatedHeroPresentation} | null)?.presentation ?? null);
};

export const updateAnimatedHeroAreaConfig = async (
  presentation: AnimatedHeroPresentation,
): Promise<AnimatedHeroPresentation> => {
  const response = await fetch(`${API_BASE_URL}/api/backend/api/admin/animated-hero/area-config`, {
    method: 'PATCH',
    headers: {
      ...getAdminSessionHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({presentation}),
    cache: 'no-store',
  });
  const result = requireSuccess(
    await parseJson(response),
    'Failed to update animated hero area config',
  );
  return ((result.data as {presentation?: AnimatedHeroPresentation} | null)?.presentation ?? {});
};
