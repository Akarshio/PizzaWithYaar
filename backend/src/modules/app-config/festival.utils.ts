import type { FestivalCampaign } from './app-config.types.js';

export function isFestivalLive(
  campaign: FestivalCampaign,
  now = new Date(),
): boolean {
  if (!campaign.enabled) return false;

  const startsAt = campaign.startsAt ? new Date(campaign.startsAt) : null;
  const endsAt = campaign.endsAt ? new Date(campaign.endsAt) : null;

  if (startsAt && Number.isNaN(startsAt.getTime())) return false;
  if (endsAt && Number.isNaN(endsAt.getTime())) return false;
  if (startsAt && now < startsAt) return false;
  if (endsAt && now > endsAt) return false;

  return true;
}

export function resolveFestivalCampaigns(
  campaigns: readonly FestivalCampaign[],
  now = new Date(),
): FestivalCampaign[] {
  const resolved = campaigns.map((campaign) => ({
    ...campaign,
    active: isFestivalLive(campaign, now),
  }));

  const live = resolved
    .filter((campaign) => campaign.active)
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

  const activeId = live[0]?.id ?? null;

  return resolved.map((campaign) => ({
    ...campaign,
    active: campaign.id === activeId,
  }));
}
