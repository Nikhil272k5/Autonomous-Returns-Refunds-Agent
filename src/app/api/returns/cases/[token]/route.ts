import { route } from "@/lib/api";
import { getPublicCase } from "@/lib/cases/queries";

export const GET = route<{ token: string }>(
  { rateLimit: { key: "track", limit: 30, windowMs: 60_000 } },
  async (_req, _ctx, { token }) => {
    return getPublicCase(token);
  },
);
