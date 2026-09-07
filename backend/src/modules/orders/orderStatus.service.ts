// ============================================================
// CENTRALIZED ORDER STATUS TRANSITIONS
// ============================================================

export type CentralOrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "ready"
  | "delivery"
  | "completed"
  | "cancelled";

const VALID_TRANSITIONS:
  Readonly<
    Record<
      CentralOrderStatus,
      readonly CentralOrderStatus[]
    >
  > = {
  pending: [],
  confirmed: ["preparing"],
  preparing: ["ready"],
  ready: ["delivery"],
  delivery: ["completed"],
  completed: [],
  cancelled: [],
};

export const canTransitionOrderStatus =
  (
    from: CentralOrderStatus,
    to: CentralOrderStatus,
  ): boolean => {
    if (from === to) {
      return true;
    }

    return (
      VALID_TRANSITIONS[from]?.includes(to) ??
      false
    );
  };

export const assertOrderStatusTransition =
  (
    from: CentralOrderStatus,
    to: CentralOrderStatus,
  ): void => {
    if (from === to) {
      return;
    }

    if (canTransitionOrderStatus(from, to)) {
      return;
    }

    throw new Error(
      `Invalid order status transition: ${from} -> ${to}`,
    );
  };
