import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { DashboardShell } from "@/components/dashboard/shell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const e = env();
  return (
    <DashboardShell
      user={user}
      demo={{ shopify: e.SHOPIFY_MODE === "mock", stripe: e.STRIPE_MODE === "mock", llm: !e.OPENAI_API_KEY }}
    >
      {children}
    </DashboardShell>
  );
}
