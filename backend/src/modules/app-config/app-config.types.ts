export type AppConfigSectionType =
  | "menuHeader"
  | "search"
  | "categoryRail"
  | "featuredProduct"
  | "productCarousel"
  | "productArcCarousel"
  | "productGrid"
  | "banner"
  | "offerCard"
  | "sectionHeader"
  | "spacer"
  | "hero"
  | "promoStrip"
  | "featuredCollections";

export interface AppConfigSection {
  id: string;
  type: AppConfigSectionType;
  variant?: string;
  title?: string;
  subtitle?: string;
  imageUrl?: string;
  enabled?: boolean;
  dataSource?: string;
  config?: Record<string, unknown>;
}

export interface AppThemeConfig {
  primary: string;
  primarySoft: string;
  background: string;
  surface: string;
  text: string;
  muted: string;
  cardRadius: number;
  buttonRadius: number;
}

export interface AppFeatureFlags {
  festiveMode: boolean;
  dynamicHome: boolean;
  dynamicMenu: boolean;
  arcCarousel: boolean;
}

export interface FestivalCampaign {
  id: string;
  name: string;
  enabled: boolean;
  active?: boolean;
  assetBase: string;
  assetKey?: string;
  imageUrl?: string;
  title?: string;
  subtitle?: string;
  ctaText?: string;
  startsAt?: string;
  endsAt?: string;
  priority?: number;
}

export interface AppConfig {
  version: number;
  maintenance: boolean;
  theme: AppThemeConfig;
  features: AppFeatureFlags;

  home: {
    sections: AppConfigSection[];
    festivalCampaigns: readonly FestivalCampaign[];
  };

  menu: {
    sections: AppConfigSection[];
  };
}


