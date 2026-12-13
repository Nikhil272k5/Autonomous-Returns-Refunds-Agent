import { env } from "@/lib/env";
import { route } from "@/lib/api";
import { getSessionUser } from "@/lib/auth/session";

export const GET = route({ rateLimit: { key: "me", limit: 120, windowMs: 60_000 } }, async () => {
  const user = await getSessionUser();
  const e = env();
  return {
    user,
    demo: {
      shopify: e.SHOPIFY_MODE === "mock",
      stripe: e.STRIPE_MODE === "mock",
      llm: !e.OPENAI_API_KEY,
      email: !e.RESEND_API_KEY,
    },
    approvalNoteRequired: e.APPROVAL_NOTE_REQUIRED,
  };
});
