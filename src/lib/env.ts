import { z } from "zod";

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? def : v.toLowerCase() === "true"));

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  APP_URL: z.string().default("http://127.0.0.1:3000"),
  DATABASE_URL: z.string().default("postgresql://postgres@127.0.0.1:5433/refundops?schema=public"),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, "ENCRYPTION_KEY must be 64 hex chars"),
  DEMO_AUTH_ENABLED: bool(false),
  SHOPIFY_MODE: z.enum(["mock", "live"]).default("mock"),
  STRIPE_MODE: z.enum(["mock", "test"]).default("mock"),
  STRIPE_REFUNDS_ENABLED: bool(false),
  APPROVAL_NOTE_REQUIRED: bool(false),
  SHOPIFY_STORE_DOMAIN: z.string().optional(),
  SHOPIFY_ADMIN_ACCESS_TOKEN: z.string().optional(),
  SHOPIFY_API_VERSION: z.string().default("2025-07"),
  SHOPIFY_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  OPENAI_BASE_URL: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("RefundOps <returns@example.com>"),
  SLACK_WEBHOOK_URL: z.string().optional(),
  UPLOAD_DIR: z.string().default("./uploads"),
  UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(5_242_880),
  AGENT_CHECKPOINTER: z.enum(["postgres", "memory"]).default("postgres"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Server-only. Never import from client components: values include secrets. */
export function env(): Env {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`Invalid environment configuration: ${issues}`);
    }
    cached = parsed.data;
  }
  return cached;
}

export function resetEnvCache() {
  cached = undefined;
}
