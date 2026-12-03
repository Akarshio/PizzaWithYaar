/**
 * Safe, customer-facing projection for the existing authenticated order-detail
 * endpoint. Historical order item fields are copied without recalculation; only
 * the current catalogue image URL is attached as presentation metadata.
 */
export type CustomerOrderDetailsItem = {
  /** Stable reference to the menu item; Mongoose ObjectId and string IDs are both accepted. */
  itemId?: unknown;
};

export type CustomerOrderDetailsOrder<TItem extends CustomerOrderDetailsItem = CustomerOrderDetailsItem> = {
  orderId?: string;
  outletId?: unknown;
  total: number;
  paymentMethod?: string;
  paymentStatus?: string;
  items?: TItem[];
};

export type CustomerOrderDetailsOutlet = {
  _id?: unknown;
  name?: unknown;
  location?: {
    address?: unknown;
    latitude?: unknown;
    longitude?: unknown;
  } | null;
  supportPhone?: unknown;
  whatsappNumber?: unknown;
} | null;

export type CustomerOrderDetailsPayment = {
  method?: unknown;
  status?: unknown;
  amount?: unknown;
  transactionId?: unknown;
  upiTransactionReference?: unknown;
  cashfreeBankReference?: unknown;
  cashfreePaymentId?: unknown;
  upiProviderTransactionId?: unknown;
  paidAt?: unknown;
  createdAt?: unknown;
} | null;

export type CustomerOrderDetailsMenuImage = {
  _id?: unknown;
  imageUrl?: unknown;
};

const idString = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value);

const cleanString = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const finiteNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const buildCustomerOrderDetailsExtras = <TItem extends CustomerOrderDetailsItem>(input: {
  order: CustomerOrderDetailsOrder<TItem>;
  outlet: CustomerOrderDetailsOutlet;
  payment: CustomerOrderDetailsPayment;
  menuImages: CustomerOrderDetailsMenuImage[];
}) => {
  const imageByProductId = new Map<string, string>();
  for (const product of input.menuImages) {
    const id = idString(product._id);
    const imageUrl = cleanString(product.imageUrl);
    if (id && imageUrl) imageByProductId.set(id, imageUrl);
  }

  const items = (input.order.items ?? []).map((item) => ({
    ...item,
    imageUrl: imageByProductId.get(idString(item.itemId)) ?? null,
  }));

  const outlet = input.outlet
    ? {
        id: idString(input.outlet._id) || idString(input.order.outletId),
        name: cleanString(input.outlet.name),
        address: cleanString(input.outlet.location?.address),
        latitude: finiteNumber(input.outlet.location?.latitude),
        longitude: finiteNumber(input.outlet.location?.longitude),
        supportPhone: cleanString(input.outlet.supportPhone),
        whatsappNumber: cleanString(input.outlet.whatsappNumber),
      }
    : null;

  const paymentMethod = cleanString(input.payment?.method) ??
    cleanString(input.order.paymentMethod) ?? "pending";
  const paymentStatus = cleanString(input.payment?.status) ??
    cleanString(input.order.paymentStatus) ?? "pending";
  const total = Math.max(0, finiteNumber(input.order.total) ?? 0);
  const paymentAmount = Math.max(0, finiteNumber(input.payment?.amount) ?? total);
  const amountPaid = paymentStatus === "paid" ? paymentAmount : 0;
  const amountOutstanding = paymentStatus === "paid"
    ? Math.max(0, total - amountPaid)
    : total;

  const transactionReference =
    cleanString(input.payment?.transactionId) ??
    cleanString(input.payment?.upiTransactionReference) ??
    cleanString(input.payment?.cashfreeBankReference) ??
    cleanString(input.payment?.cashfreePaymentId) ??
    cleanString(input.payment?.upiProviderTransactionId);

  const paymentDetails = {
    method: paymentMethod,
    status: paymentStatus,
    amount: finiteNumber(input.payment?.amount) ?? total,
    amountPaid,
    amountOutstanding,
    transactionReference,
    paidAt: input.payment?.paidAt ?? null,
    createdAt: input.payment?.createdAt ?? null,
  };

  return { items, outletDetails: outlet, paymentDetails };
};
