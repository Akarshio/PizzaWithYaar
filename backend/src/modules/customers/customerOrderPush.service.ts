import type { Types } from 'mongoose';
import { getFirebaseMessaging } from '../../config/firebaseAdmin.js';
import { CustomerDevice } from './customerDevice.model.js';
import { Order } from '../orders/order.model.js';
import { calculateEtaForOrder, type CustomerEta } from '../eta/eta.service.js';

export type CustomerOrderNotificationEvent =
  | 'order_placed'
  | 'order_accepted'
  | 'preparing'
  | 'ready'
  | 'delivery'
  | 'completed'
  | 'cancelled';

const EVENT_COPY: Record<
  CustomerOrderNotificationEvent,
  {title: string; body: (orderId: string) => string; orderStatus: string}
> = {
  order_placed: {
    title: 'Order Placed',
    body: orderId => `Your order #${orderId} has been placed successfully.`,
    orderStatus: 'pending',
  },
  order_accepted: {
    title: 'Order Accepted',
    body: orderId => `Your order #${orderId} has been accepted by the restaurant.`,
    orderStatus: 'accepted',
  },
  preparing: {
    title: 'Preparing',
    body: orderId => `Your order #${orderId} is now being prepared.`,
    orderStatus: 'preparing',
  },
  ready: {
    title: 'Ready',
    body: orderId => `Your order #${orderId} is ready to go.`,
    orderStatus: 'ready',
  },
  delivery: {
    title: 'Out for Delivery',
    body: orderId => `Your order #${orderId} is out for delivery.`,
    orderStatus: 'delivery',
  },
  completed: {
    title: 'Delivered',
    body: orderId => `Your order #${orderId} has been completed. Enjoy!`,
    orderStatus: 'completed',
  },
  cancelled: {
    title: 'Cancelled',
    body: orderId => `Your order #${orderId} has been cancelled.`,
    orderStatus: 'cancelled',
  },
};

const chunk = <T>(items: T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
};

const deactivateInvalidTokens = async (tokens: string[]): Promise<void> => {
  if (!tokens.length) return;

  await CustomerDevice.updateMany(
    {token: {$in: tokens}},
    {
      $set: {
        active: false,
        lastSeenAt: new Date(),
      },
    },
  );
};

export const sendCustomerOrderPush = async (
  customerId: Types.ObjectId | string,
  orderId: string,
  event: CustomerOrderNotificationEvent,
): Promise<void> => {
  try {
    const devices = await CustomerDevice.find({
      customerId,
      active: true,
    })
      .select({token: 1})
      .lean();

    const tokens = Array.from(
      new Set(
        devices
          .map(device => String(device.token ?? '').trim())
          .filter(Boolean),
      ),
    );

    if (!tokens.length) return;

    const copy = EVENT_COPY[event];

    let customerEta: CustomerEta | null = null;

    try {
      const order = await Order.findOne({
        orderId: orderId.trim(),
        customerId,
        source: 'customer_app',
      }).lean();

      if (order) {
        customerEta = await calculateEtaForOrder(order);
      }
    } catch (error) {
      console.warn('[CUSTOMER_ORDER_FCM] ETA calculation failed', {
        orderId,
        event,
        error: error instanceof Error ? error.message : error,
      });
    }

    const isEtaNotificationEvent =
      event !== 'completed' &&
      event !== 'cancelled';

    const notificationBody =
      isEtaNotificationEvent && customerEta
        ? `Deliver in ${customerEta.minMinutes} minutes.`
        : copy.body(orderId);

    const messaging = getFirebaseMessaging();
    const invalidTokens: string[] = [];

    for (const tokenChunk of chunk(tokens, 500)) {
      const response = await messaging.sendEachForMulticast({
        tokens: tokenChunk,
        notification: {
          title: copy.title,
          body: notificationBody,
        },
        data: {
          type: 'ORDER_STATUS',
          orderId,
          orderStatus: copy.orderStatus,
          ...(customerEta
            ? {
                etaMinMinutes: String(customerEta.minMinutes),
                etaMaxMinutes: String(customerEta.maxMinutes),
                etaSource: customerEta.source,
              }
            : {}),
        },
      });

      response.responses.forEach((item, index) => {
        const code = item.error?.code;
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token'
        ) {
          invalidTokens.push(tokenChunk[index]);
        }
      });
    }

    await deactivateInvalidTokens(invalidTokens);
  } catch (error) {
    console.error('[CUSTOMER_ORDER_FCM] notification failed', {
      customerId: String(customerId),
      orderId,
      event,
      error,
    });
  }
};
