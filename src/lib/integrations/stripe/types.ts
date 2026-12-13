export interface StripePayment {
  paymentIntentId: string;
  chargeId: string | null;
  amount: number;
  amountRefunded: number;
  currency: string;
  status: string;
  refundable: boolean;
}

export interface StripeRefundResult {
  id: string;
  status: "succeeded" | "pending" | "failed" | "canceled" | "requires_action";
  amount: number;
  currency: string;
  failureReason?: string | null;
  raw: Record<string, unknown>;
}

export class StripeProviderError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly raw?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface StripeProvider {
  readonly mode: "mock" | "test";
  /** Always re-fetched immediately before a refund is executed. */
  getPayment(paymentIntentId: string): Promise<StripePayment>;
  createRefund(params: {
    paymentIntentId: string;
    amount: number;
    idempotencyKey: string;
    metadata: Record<string, string>;
  }): Promise<StripeRefundResult>;
  testConnection(): Promise<{ ok: boolean; message: string; livemode?: boolean }>;
}
