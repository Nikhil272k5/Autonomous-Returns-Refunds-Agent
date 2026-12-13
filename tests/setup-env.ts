/**
 * Test environment. Deterministic, secret-free values: tests never use real provider credentials,
 * and always run against the mock Shopify/Stripe/LLM/email providers.
 */
process.env.AUTH_SECRET = "test-auth-secret-test-auth-secret-1234";
process.env.ENCRYPTION_KEY = "0".repeat(32) + "1".repeat(32);
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres@127.0.0.1:5433/refundops_test?schema=public";
process.env.SHOPIFY_MODE = "mock";
process.env.STRIPE_MODE = "mock";
process.env.STRIPE_REFUNDS_ENABLED = "false";
process.env.AGENT_CHECKPOINTER = "memory";
process.env.APPROVAL_NOTE_REQUIRED = "false";
process.env.UPLOAD_DIR = "./.local/test-uploads";
delete process.env.OPENAI_API_KEY;
delete process.env.RESEND_API_KEY;
delete process.env.SLACK_WEBHOOK_URL;
