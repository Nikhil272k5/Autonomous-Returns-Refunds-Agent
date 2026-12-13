import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { SessionUser } from "@/lib/auth/session";
import { DEFAULT_POLICY_RULES } from "@/lib/policy-engine/rules";

export const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

export interface World {
  admin: SessionUser;
  manager: SessionUser;
  agent: SessionUser;
  viewer: SessionUser;
  policyId: string;
}

const asSession = (u: {
  id: string;
  name: string;
  email: string;
  role: SessionUser["role"];
}): SessionUser => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
});

/** Users + a published policy. Idempotent per test file because the DB is reset once per run. */
export async function seedWorld(): Promise<World> {
  const tag = randomUUID().slice(0, 8);
  const mk = async (role: SessionUser["role"]) =>
    asSession(
      await db.user.create({
        data: {
          name: `${role} ${tag}`,
          email: `${role.toLowerCase()}-${tag}@test.local`,
          role,
          passwordHash: "not-a-real-hash",
        },
      }),
    );
  const [admin, manager, agent, viewer] = [
    await mk("ADMIN"),
    await mk("MANAGER"),
    await mk("SUPPORT_AGENT"),
    await mk("VIEWER"),
  ];
  await db.policy.updateMany({ where: { status: "PUBLISHED" }, data: { status: "ARCHIVED" } });
  const policy = await db.policy.create({
    data: {
      name: `Test Policy ${tag}`,
      version: 1,
      status: "PUBLISHED",
      createdById: admin.id,
      publishedById: admin.id,
      effectiveFrom: daysAgo(100),
      customerFacingText: "Test policy",
      structuredRulesJson: DEFAULT_POLICY_RULES as unknown as Prisma.InputJsonValue,
    },
  });
  return { admin, manager, agent, viewer, policyId: policy.id };
}

export interface MadeOrder {
  orderNumber: string;
  email: string;
  itemId: string;
  orderId: string;
  customerId: string;
  paymentIntentId: string;
}

/**
 * A delivered, paid, single-item order. `fail` makes the Stripe mock reject the refund.
 * Unit price 5000, tax 400, shipping 500 -> total 5900.
 */
export async function makeOrder(
  opts: {
    fail?: boolean;
    deliveredDaysAgo?: number;
    chargebacks?: number;
    priorRefundRequests?: number;
    unitPrice?: number;
  } = {},
): Promise<MadeOrder> {
  const id = randomUUID().slice(0, 10);
  const email = `cust-${id}@example.com`;
  const unitPrice = opts.unitPrice ?? 5000;
  const total = unitPrice + 400 + 500;
  const paymentIntentId = `pi_test_${opts.fail ? "fail_" : ""}${id}`;
  const customer = await db.customer.create({
    data: {
      shopifyCustomerId: `gid-test-${id}`,
      email,
      firstName: "Test",
      lastName: "Customer",
      accountCreatedAt: daysAgo(400),
      totalOrders: 3,
      totalSpent: 90_000,
      chargebackCount: opts.chargebacks ?? 0,
      refundRequestCount: opts.priorRefundRequests ?? 0,
    },
  });
  const order = await db.order.create({
    data: {
      shopifyOrderId: `gid-order-${id}`,
      orderNumber: `T${id}`,
      customerId: customer.id,
      currency: "USD",
      totalAmount: total,
      subtotalAmount: unitPrice,
      taxAmount: 400,
      shippingAmount: 500,
      financialStatus: "paid",
      fulfillmentStatus: "fulfilled",
      stripePaymentIntentId: paymentIntentId,
      stripeChargeId: `ch_${id}`,
      trackingNumber: `TRK${id}`,
      carrier: "UPS",
      orderDate: daysAgo((opts.deliveredDaysAgo ?? 5) + 4),
      deliveryDate: daysAgo(opts.deliveredDaysAgo ?? 5),
      items: {
        create: [
          {
            shopifyLineItemId: `gid-line-${id}`,
            productId: `prod-${id}`,
            variantId: `var-${id}`,
            sku: `SKU-${id}`,
            title: "Test Sneakers",
            quantity: 1,
            fulfilledQuantity: 1,
            unitPrice,
            totalPrice: unitPrice,
            productCategory: "footwear",
          },
        ],
      },
    },
    include: { items: true },
  });
  return {
    orderNumber: order.orderNumber,
    email,
    itemId: order.items[0].shopifyLineItemId,
    orderId: order.id,
    customerId: customer.id,
    paymentIntentId,
  };
}

export const cid = () => `test-${randomUUID()}`;
