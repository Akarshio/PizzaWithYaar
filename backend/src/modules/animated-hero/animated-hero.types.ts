export const ANIMATED_HERO_ACTION_TYPES = [
  'menu',
  'category',
  'cart',
  'orders',
  'external-url',
] as const;

export type AnimatedHeroActionType = (typeof ANIMATED_HERO_ACTION_TYPES)[number];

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

export type AnimatedHeroAnimationAreaBackgroundMediaType =
  | 'png'
  | 'webp'
  | 'gif'
  | 'lottie-json'
  | 'dotlottie';

export interface AnimatedHeroAnimationAreaBackground {
  type:
    | 'solid'
    | 'gradient'
    | AnimatedHeroAnimationAreaBackgroundMediaType;
  color?: string;
  startColor?: string;
  endColor?: string;
  angle?: number;
  assetUrl?: string;
}

export interface AnimatedHeroAnimationAreaConfig {
  fixedAspectRatio?: number;
  foregroundMaxWidth?: number;
  background?: AnimatedHeroAnimationAreaBackground;
}

export interface AnimatedHeroSurfaceStateConfig {
  /** Background appearance only. Liquid Glass/backdrop blur is intentionally unsupported. */
  mode?: 'transparent' | 'solid' | 'gradient';
  tintColor?: string;
  opacity?: number;
  gradientStartColor?: string;
  gradientEndColor?: string;
  gradientAngle?: number;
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
  eyebrowFontWeight?: AnimatedHeroFontWeight;
  titleFontWeight?: AnimatedHeroFontWeight;
  subtitleFontWeight?: AnimatedHeroFontWeight;
  alignment?: 'left' | 'center' | 'right';
}

export interface AnimatedHeroCtaConfig {
  // Native CTA remains disabled. Text is retained as canonical JSON metadata.
  enabled?: false;
  text?: string;
  action?: AnimatedHeroAction;
}

export interface AnimatedHeroCategoryStateConfig {
  iconOutlineColor?: string;
  labelColor?: string;
}

export interface AnimatedHeroCategoryConfig {
  states?: Partial<Record<AnimatedHeroVisualStateKey, AnimatedHeroCategoryStateConfig>>;
  labelColor?: string;
  iconOutlineColor?: string;
}

export interface AnimatedHeroDistancePillConfig {
  backgroundColor?: string;
  textColor?: string;
}

export interface AnimatedHeroCartCardConfig {
  backgroundColor?: string;
  textColor?: string;
  iconColor?: string;
  iconOutlineColor?: string;
}

export interface AnimatedHeroHeaderConfig {
  textColor?: string;
  states?: Partial<Record<AnimatedHeroVisualStateKey, AnimatedHeroHeaderConfig>>;
}

export interface AnimatedHeroVisualStateConfig {
  backgroundColor?: string;
  activeBackgroundColor?: string;
  textColor?: string;
  activeTextColor?: string;
  iconColor?: string;
  activeIconColor?: string;
  iconBackgroundColor?: string;
  activeIconBackgroundColor?: string;
  icon?: string;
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
  distancePill?: AnimatedHeroDistancePillConfig;
  cartCard?: AnimatedHeroCartCardConfig;
  animationArea?: AnimatedHeroAnimationAreaConfig;
}
