import type {
  AppConfig,
  AppConfigSection,
  FestivalCampaign,
} from './app-config.types';
import AppConfigModel from './app-config.model.js';
import { resolveFestivalCampaigns } from './festival.utils.js';
import { publicUrlForKey } from './r2.service.js';

const homeSections: AppConfigSection[] = [
  {
    id: 'home-search',
    type: 'search',
    variant: 'rounded',
    enabled: true,
    config: {
      placeholder: 'Search pizza, sides, drinksâ€¦',
    },
  },
  {
    id: 'home-featured-collections',
    type: 'featuredCollections',
    variant: 'rail',
    enabled: true,
    title: 'Featured this week',
    subtitle: 'Curated offers picked for you',
    config: {
      limit: 4,
      cardWidth: 168,
      cardImageHeight: 108,
      cardBorderWidth: 3,
      cardBorderColor: '#2F73D9',
      cardBorderRadius: 20,
      cardBackgroundColor: '#FFFFFF',
      cardImageBackgroundColor: '#FFF8F0',
      contentPadding: 11,
      accentColor: '#2F73D9',
      arrowBackgroundColor: '#2F73D9',
      arrowForegroundColor: '#FFFFFF',
      gap: 10,
      marginTop: 21,
    },
  },
  {
    id: 'home-festival-banner',
    type: 'banner',
    variant: 'festival',
    enabled: true,
  },
  {
    id: 'home-category-rail',
    type: 'categoryRail',
    variant: 'rounded',
    enabled: true,
    config: {
      items: [
        { category: 'Veg Pizza', name: 'Pizzas', icon: 'pizza-outline' },
        { category: 'Momo', name: 'Momos', icon: 'restaurant-outline' },
        { category: 'Cold Drinks', name: 'Drinks', icon: 'cafe-outline' },
        { category: 'Dessert', name: 'Desserts', icon: 'ice-cream-outline' },
      ],
      ctaText: 'See all',
    },
  },
  {
    id: 'home-offers',
    type: 'offerCard',
    variant: 'offersForYou',
    enabled: true,
    title: 'Offers for you',
    subtitle: 'available now',
    config: {
      limit: 6,
      showCommonOffers: true,
      showPersonalCoupons: true,
    },
  },
  {
    id: 'home-popular',
    type: 'productCarousel',
    variant: 'featured',
    enabled: true,
    config: {
      limit: 6,
    },
    title: 'Popular near you',
    dataSource: 'popular',
  },
  {
    id: 'home-recent',
    type: 'productCarousel',
    variant: 'featured',
    enabled: true,
    dataSource: 'recent',
    config: {
      limit: 6,
    },
    title: 'Recently added',
  },
  {
    id: 'home-delivery-promo',
    type: 'promoStrip',
    variant: 'homeBottom',
    enabled: true,
    title: 'Fast delivery, made for your Yaar',
    subtitle: 'Add your favourites and order from your nearest outlet.',
    config: {
      icon: 'bicycle-outline',
      accentColor: '#18B978',
      visibleOn: 'home',
      height: 76,
      bottomOffset: 88,
    },
  },
];



export async function ensureFestivalConfig() {
  let config = await AppConfigModel.findOne({ key: "default" });

  if (!config) {
    try {
      config = await AppConfigModel.create({
        key: "default",
        version: 1,
        festivalCampaigns: [],
      });
    } catch (error: any) {
      if (error?.code !== 11000) throw error;
      config = await AppConfigModel.findOne({ key: "default" });
    }
  }

  if (!config) {
    throw new Error("App configuration could not be initialized");
  }

  return config;
}

export async function getFestivalCampaigns() {
  const config = await ensureFestivalConfig();

  const campaigns = (config.festivalCampaigns as any[]).map((campaign) => {
    const plain =
      typeof campaign?.toObject === "function"
        ? campaign.toObject()
        : campaign;

    return {
      ...plain,
      imageUrl: plain.assetKey
        ? publicUrlForKey(plain.assetKey)
        : plain.imageUrl,
    };
  });

  return resolveFestivalCampaigns(campaigns as FestivalCampaign[]);
}

export async function createFestivalCampaign(
  data: Omit<FestivalCampaign, "active">,
) {
  const config = await ensureFestivalConfig();

  if (!data.id.trim()) throw new Error("Festival ID is required");
  if (!data.name.trim()) throw new Error("Festival name is required");
  if (!data.assetBase.trim()) throw new Error("Festival asset base is required");

  const normalized = {
    ...data,
    id: data.id.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
    name: data.name.trim(),
    assetBase: data.assetBase.trim(),
    imageUrl: data.imageUrl?.trim() || undefined,
    title: data.title?.trim() || undefined,
    subtitle: data.subtitle?.trim() || undefined,
    ctaText: data.ctaText?.trim() || undefined,
    priority: Number(data.priority ?? 0),
    enabled: data.enabled !== false,
  };

  if (config.festivalCampaigns.some((item: FestivalCampaign) => item.id === normalized.id)) {
    throw new Error("A festival with this ID already exists");
  }

  config.festivalCampaigns.push(normalized as FestivalCampaign);
  config.version += 1;
  await config.save();
  return normalized;
}

export async function updateFestivalCampaign(
  id: string,
  data: Partial<Omit<FestivalCampaign, "id" | "active">>,
) {
  const config = await ensureFestivalConfig();
  const index = config.festivalCampaigns.findIndex((item: FestivalCampaign) => item.id === id);

  if (index < 0) throw new Error("Festival campaign not found");

  const current = config.festivalCampaigns[index];
  const updated: FestivalCampaign = {
    ...current,
    ...data,
    id: current.id,
    name: data.name?.trim() || current.name,
    assetBase: data.assetBase?.trim() || current.assetBase,
    imageUrl: data.imageUrl?.trim() || undefined,
    title: data.title?.trim() || undefined,
    subtitle: data.subtitle?.trim() || undefined,
    ctaText: data.ctaText?.trim() || undefined,
    enabled: data.enabled ?? current.enabled,
    priority: Number(data.priority ?? current.priority ?? 0),
  };

  if (!updated.name || !updated.assetBase) {
    throw new Error("Festival name and asset base are required");
  }

  config.festivalCampaigns[index] = updated;
  config.version += 1;
  await config.save();
  return updated;
}

export async function deleteFestivalCampaign(id: string) {
  const config = await ensureFestivalConfig();
  const next = config.festivalCampaigns.filter((item: FestivalCampaign) => item.id !== id);

  if (next.length === config.festivalCampaigns.length) {
    throw new Error("Festival campaign not found");
  }

  config.festivalCampaigns = next;
  config.version += 1;
  await config.save();
}

export async function getAppConfig(): Promise<AppConfig> {
  const festivalCampaigns = await getFestivalCampaigns();

  return {
    version: 3,
    maintenance: false,

    theme: {
      primary: '#E53935',
      primarySoft: '#FFF0EE',
      background: '#FFF9F6',
      surface: '#FFFFFF',
      text: '#1D1D1F',
      muted: '#747474',
      cardRadius: 22,
      buttonRadius: 14,
    },

    features: {
      festiveMode: true,
      dynamicHome: true,
      dynamicMenu: true,
      arcCarousel: true,
    },

    home: {
      sections: homeSections,
      festivalCampaigns,
    },

    menu: {
      sections: [
        {
          id: 'menu-header',
          type: 'menuHeader',
          variant: 'default',
          enabled: true,
        },
        {
          id: 'menu-search',
          type: 'search',
          variant: 'rounded',
          enabled: true,
        },
        {
          id: 'menu-category-rail',
          type: 'categoryRail',
          variant: 'pill',
          enabled: true,
        },
        {
          id: 'menu-featured',
          type: 'featuredProduct',
          variant: 'blob',
          enabled: true,
        },
        {
          id: 'menu-arc',
          type: 'productArcCarousel',
          variant: 'arc',
          enabled: true,
          config: {
            cardWidth: 84,
            gap: 16,
            arcLift: 42,
            scaleMin: 0.76,
            rotateDegrees: 10,
            showDottedTrack: true,
            showPointer: true,
          },
        },
      ],
    },
  };
}
