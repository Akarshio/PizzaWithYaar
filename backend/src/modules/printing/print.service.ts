import { IOrder } from "../orders/order.model.js";

const LINE_WIDTH = 32;

const formatMoney = (amount: number): string => {
  return `₹${amount.toFixed(2)}`;
};

const centerText = (text: string): string => {
  const trimmed = text.trim();

  if (trimmed.length >= LINE_WIDTH) {
    return trimmed.slice(0, LINE_WIDTH);
  }

  const spaces = Math.floor(
    (LINE_WIDTH - trimmed.length) / 2
  );

  return " ".repeat(spaces) + trimmed;
};

const separator = (): string => {
  return "-".repeat(LINE_WIDTH);
};

const formatItemLine = (
  name: string,
  variant: string,
  quantity: number,
  amount: number
): string => {
  const left = `${name} (${variant}) x${quantity}`;
  const right = formatMoney(amount);

  const availableSpace =
    LINE_WIDTH - right.length - 1;

  if (left.length <= availableSpace) {
    return (
      left.padEnd(availableSpace, " ") +
      " " +
      right
    );
  }

  return `${left.slice(
    0,
    availableSpace
  )} ${right}`;
};

export const generateReceipt = (
  order: IOrder
): string => {
  const lines: string[] = [];

  lines.push(centerText("PIZZA WITH YAAR"));
  lines.push(centerText("RECEIPT"));
  lines.push(separator());

  lines.push(`Order: ${order.orderId}`);

  const receiptDateTime = new Intl.DateTimeFormat(
    "en-IN",
    {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }
  ).format(order.createdAt);

  lines.push(
    `Date & Time: ${receiptDateTime}`
  );

  lines.push(separator());

  for (const item of order.items) {
    lines.push(
      formatItemLine(
        item.name,
        item.variant,
        item.quantity,
        item.unitPrice * item.quantity
      )
    );

    for (const addon of item.addons) {
      const addonAmount =
        addon.price * addon.quantity;

      const addonText =
        `+ ${addon.name} x${addon.quantity}`;

      lines.push(
        `${addonText} ${formatMoney(
          addonAmount
        )}`
      );
    }
  }

  lines.push(separator());

  lines.push(
    `Subtotal: ${formatMoney(order.subtotal)}`
  );

  if (order.offer) {
    lines.push(
      `Offer: ${order.offer.name}`
    );
  }

  if (order.discount > 0) {
    lines.push(
      `Discount: -${formatMoney(
        order.discount
      )}`
    );
  }

  lines.push(separator());

  lines.push(
    `TOTAL: ${formatMoney(order.total)}`
  );

  lines.push(
    `Payment: ${order.paymentMethod.toUpperCase()}`
  );

  lines.push(
    `Status: ${order.paymentStatus.toUpperCase()}`
  );

  lines.push(separator());

  lines.push(centerText("THANK YOU!"));
  lines.push(centerText("Visit us again"));
  lines.push("");

  return lines.join("\n");
};

/*
 * ESC/POS commands
 *
 * These are returned as a Buffer so that later
 * the CounterApp can send them directly to the
 * Bluetooth thermal printer.
 */
export const buildEscPosReceipt = (
  order: IOrder
): Buffer => {
  const receipt =
    generateReceipt(order);

  const ESC = 0x1b;
  const GS = 0x1d;

  const commands: number[] = [];

  // Initialize printer
  commands.push(
    ESC,
    0x40
  );

  // Center alignment
  commands.push(
    ESC,
    0x61,
    0x01
  );

  // Bold + larger header
  commands.push(
    ESC,
    0x45,
    0x01
  );

  commands.push(
    GS,
    0x21,
    0x11
  );

  commands.push(
    ...Buffer.from(
      "PIZZA WITH YAAR\n",
      "ascii"
    )
  );

  // Normal size
  commands.push(
    ESC,
    0x45,
    0x00
  );

  commands.push(
    GS,
    0x21,
    0x00
  );

  // Left alignment
  commands.push(
    ESC,
    0x61,
    0x00
  );

  // Receipt text
  commands.push(
    ...Buffer.from(
      receipt,
      "utf8"
    )
  );

  commands.push(
    0x0a,
    0x0a,
    0x0a
  );

  // Cut paper
  commands.push(
    GS,
    0x56,
    0x00
  );

  return Buffer.from(commands);
};