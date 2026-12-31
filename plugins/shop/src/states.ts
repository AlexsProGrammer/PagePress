// The states of an order, and which change is allowed

export const STATUSES = ['pending', 'paid', 'processing', 'shipped', 'completed', 'cancelled', 'refunded'] as const;
export type OrderStatus = (typeof STATUSES)[number];

export const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['paid', 'cancelled'],
  paid: ['processing', 'shipped', 'cancelled', 'refunded'],
  processing: ['shipped', 'cancelled', 'refunded'],
  shipped: ['completed', 'refunded'],
  completed: ['refunded'],
  cancelled: [],
  refunded: [],
};

export const canChange = (from: OrderStatus, to: OrderStatus) => TRANSITIONS[from].includes(to);

/** How a variant gets to the buyer. Here so that the admin can use it */
export const DELIVERIES_LIST = ['shipping', 'digital', 'service'] as const;
