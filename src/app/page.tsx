import Link from "next/link";
import { ArrowRight, Bot, ShieldCheck, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-6 py-16">
      <p className="mb-3 text-sm font-semibold tracking-wide text-violet-700 uppercase">ReturnFlow AI</p>
      <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
        Autonomous Returns &amp; Refunds Agent
      </h1>
      <p className="mt-4 max-w-2xl text-lg text-slate-700">
        An AI agent investigates every return, calculates the refund and drafts the reply. A human always
        approves before any money moves.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button asChild size="lg">
          <Link href="/returns">
            Start a return <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
        <Button asChild size="lg" variant="secondary">
          <Link href="/login">Operations dashboard</Link>
        </Button>
      </div>
      <dl className="mt-14 grid gap-6 sm:grid-cols-3">
        {[
          [
            Bot,
            "Agentic investigation",
            "LangGraph workflow reads Shopify orders, policy and payment history.",
          ],
          [
            UserCheck,
            "Human approval, always",
            "Execution is impossible until a manager confirms the exact amount.",
          ],
          [
            ShieldCheck,
            "Audited end to end",
            "Every decision, override and Stripe call is logged append-only.",
          ],
        ].map(([Icon, t, d]) => {
          const I = Icon as typeof Bot;
          return (
            <div key={t as string} className="rounded-xl border border-slate-200 bg-white p-5">
              <I className="mb-3 h-6 w-6 text-blue-700" aria-hidden />
              <dt className="font-semibold text-slate-900">{t as string}</dt>
              <dd className="mt-1 text-sm text-slate-700">{d as string}</dd>
            </div>
          );
        })}
      </dl>
    </main>
  );
}
