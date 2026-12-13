import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { route } from "@/lib/api";

/** Returns connection STATUS and which env vars are required. Secret values are never returned. */
export const GET = route({ permission: "integrations:view" }, async () => {
  const e = env();
  const rows = await db.integrationConnection.findMany();
  const row = (p: string) => rows.find((r) => r.provider === p);
  const set = (v?: string) => !!v;
  const cards = [
    {
      provider: "shopify",
      name: "Shopify",
      mode: e.SHOPIFY_MODE === "live" ? "live" : "demo",
      configured:
        e.SHOPIFY_MODE === "mock" || (set(e.SHOPIFY_STORE_DOMAIN) && set(e.SHOPIFY_ADMIN_ACCESS_TOKEN)),
      requiredEnv: [
        { name: "SHOPIFY_MODE", set: true },
        { name: "SHOPIFY_STORE_DOMAIN", set: set(e.SHOPIFY_STORE_DOMAIN) },
        { name: "SHOPIFY_ADMIN_ACCESS_TOKEN", set: set(e.SHOPIFY_ADMIN_ACCESS_TOKEN) },
        { name: "SHOPIFY_WEBHOOK_SECRET", set: set(e.SHOPIFY_WEBHOOK_SECRET) },
      ],
      webhook: {
        url: `${e.APP_URL}/api/webhooks/shopify`,
        topics: [
          "orders/updated",
          "fulfillments/create",
          "fulfillments/update",
          "refunds/create",
          "customers/update",
        ],
      },
      canSync: true,
    },
    {
      provider: "stripe",
      name: "Stripe",
      mode: e.STRIPE_MODE === "test" ? "test" : "demo",
      configured: e.STRIPE_MODE === "mock" || set(e.STRIPE_SECRET_KEY),
      requiredEnv: [
        { name: "STRIPE_MODE", set: true },
        { name: "STRIPE_SECRET_KEY", set: set(e.STRIPE_SECRET_KEY) },
        { name: "STRIPE_WEBHOOK_SECRET", set: set(e.STRIPE_WEBHOOK_SECRET) },
        { name: "STRIPE_REFUNDS_ENABLED", set: e.STRIPE_REFUNDS_ENABLED },
      ],
      webhook: {
        url: `${e.APP_URL}/api/webhooks/stripe`,
        topics: ["refund.updated", "charge.refunded", "charge.dispute.created"],
      },
      canSync: false,
    },
    {
      provider: "llm",
      name: "OpenAI / LLM provider",
      mode: e.OPENAI_API_KEY ? "live" : "demo",
      configured: true,
      requiredEnv: [
        { name: "OPENAI_API_KEY", set: set(e.OPENAI_API_KEY) },
        { name: "OPENAI_MODEL", set: true },
        { name: "OPENAI_BASE_URL", set: set(e.OPENAI_BASE_URL) },
      ],
      webhook: null,
      canSync: false,
    },
    {
      provider: "resend",
      name: "Resend email",
      mode: e.RESEND_API_KEY ? "live" : "demo",
      configured: true,
      requiredEnv: [
        { name: "RESEND_API_KEY", set: set(e.RESEND_API_KEY) },
        { name: "EMAIL_FROM", set: true },
      ],
      webhook: null,
      canSync: false,
    },
    {
      provider: "slack",
      name: "Slack (optional)",
      mode: e.SLACK_WEBHOOK_URL ? "live" : "demo",
      configured: set(e.SLACK_WEBHOOK_URL),
      requiredEnv: [{ name: "SLACK_WEBHOOK_URL", set: set(e.SLACK_WEBHOOK_URL) }],
      webhook: null,
      canSync: false,
    },
  ].map((c) => ({
    ...c,
    status: row(c.provider)?.status ?? "NOT_CONFIGURED",
    lastCheckedAt: row(c.provider)?.lastCheckedAt ?? null,
    lastSyncedAt: row(c.provider)?.lastSyncedAt ?? null,
  }));
  return { integrations: cards, stripeRefundsEnabled: e.STRIPE_REFUNDS_ENABLED };
});
