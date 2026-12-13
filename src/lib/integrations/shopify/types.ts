/** Normalized commerce order, independent of the Shopify wire format. */
export interface CommerceItem {
  shopifyLineItemId: string;
  productId: string;
  variantId: string;
  sku: string;
  title: string;
  quantity: number;
  fulfilledQuantity: number;
  refundedQuantity: number;
  unitPrice: number;
  totalPrice: number;
  productCategory: string;
  tags: string[];
  isFinalSale: boolean;
  isDigital: boolean;
  isReturnable: boolean;
  imageUrl?: string | null;
}

export interface CommerceOrder {
  shopifyOrderId: string;
  orderNumber: string;
  customer: {
    shopifyCustomerId: string;
    email: string;
    firstName: string;
    lastName: string;
    phone?: string | null;
    country: string;
    accountCreatedAt: Date;
    totalOrders: number;
    totalSpent: number;
    chargebackCount: number;
  };
  currency: string;
  totalAmount: number;
  subtotalAmount: number;
  taxAmount: number;
  shippingAmount: number;
  discountAmount: number;
  refundedAmount: number;
  financialStatus: string;
  fulfillmentStatus: string;
  shippingCountry: string;
  paymentMethod: string;
  stripePaymentIntentId: string | null;
  stripeChargeId: string | null;
  trackingNumber: string | null;
  carrier: string | null;
  orderDate: Date;
  deliveryDate: Date | null;
  tags: string[];
  items: CommerceItem[];
}

export type RefundTag = "refund-requested" | "refund-approved" | "refund-issued" | "refund-rejected";

export interface ShopifyProvider {
  readonly mode: "mock" | "live";
  getOrderByNumber(orderNumber: string, email: string): Promise<CommerceOrder | null>;
  getOrderById(shopifyOrderId: string): Promise<CommerceOrder | null>;
  /** Add a tag (idempotent) and optionally an internal note. */
  updateOrder(shopifyOrderId: string, update: { addTag?: RefundTag; note?: string }): Promise<void>;
  testConnection(): Promise<{ ok: boolean; message: string; shopName?: string }>;
  syncOrders(): Promise<{ synced: number }>;
}
