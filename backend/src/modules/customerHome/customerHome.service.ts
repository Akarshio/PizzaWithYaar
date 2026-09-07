import { getHomeCoupons } from "../coupons/coupon.service.js";

export interface CustomerHomeOffersForYou {
  coupons: Awaited<ReturnType<typeof getHomeCoupons>>;
}

export const getCustomerHomeOffersForYou = async (
  customerId: string,
  outletId: string,
): Promise<CustomerHomeOffersForYou> => {
  const coupons = await getHomeCoupons(customerId, outletId);

  return { coupons };
};
