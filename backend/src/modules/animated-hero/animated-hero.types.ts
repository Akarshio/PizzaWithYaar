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

export interface AnimatedHeroVisualConfig {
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

export interface AnimatedHeroHeaderConfig {
  labelColor?: string;
  textColor?: string;
  metaColor?: string;
  iconColor?: string;
  cartBackgroundColor?: string;
  cartBorderColor?: string;
}

export interface AnimatedHeroCategoryConfig {
  labelColor?: string;
  iconColor?: string;
  iconSize?: number;
  chipBackgroundColor?: string;
  chipBorderColor?: string;
  iconOverrides?: Array<{key: string; icon: string}>;
}

export interface AnimatedHeroPresentation {
  background?: AnimatedHeroBackground;
  text?: AnimatedHeroTextConfig;
  cta?: AnimatedHeroCtaConfig;
  header?: AnimatedHeroHeaderConfig;
  categories?: AnimatedHeroCategoryConfig;
  quickDelivery?: AnimatedHeroVisualConfig;
  takeaway?: AnimatedHeroVisualConfig;
}
