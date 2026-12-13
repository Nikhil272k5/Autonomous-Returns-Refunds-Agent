"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  BarChart3,
  FileClock,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Plug,
  ScrollText,
  ShieldCheck,
  Users,
  X,
  FlaskConical,
} from "lucide-react";
import { cn, titleCase } from "@/lib/utils";
import { api } from "@/lib/client-api";
import { Badge } from "@/components/shared/badges";

const NAV = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/dashboard/cases", label: "Refund Cases", icon: FolderKanban },
  { href: "/dashboard/policies", label: "Policies", icon: FileClock },
  { href: "/dashboard/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/dashboard/audit-logs", label: "Audit Logs", icon: ScrollText },
  { href: "/dashboard/settings/integrations", label: "Integrations", icon: Plug },
  { href: "/dashboard/settings/team", label: "Team", icon: Users },
];

export function DashboardShell({
  user,
  demo,
  children,
}: {
  user: { name: string; email: string; role: string };
  demo: { shopify: boolean; stripe: boolean; llm: boolean };
  children: React.ReactNode;
}) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const isDemo = demo.shopify || demo.stripe || demo.llm;

  const sidebar = (
    <nav aria-label="Primary" className="bg-navy-950 flex h-full flex-col text-slate-300">
      <div className="flex h-16 items-center gap-2 border-b border-white/10 px-5 text-white">
        <ShieldCheck className="h-6 w-6 text-blue-400" aria-hidden />
        <span className="font-semibold">RefundOps AI</span>
      </div>
      <ul className="flex-1 space-y-1 p-3">
        {NAV.map((n) => {
          const active = n.exact ? path === n.href : path.startsWith(n.href);
          return (
            <li key={n.href}>
              <Link
                href={n.href}
                onClick={() => setOpen(false)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium",
                  active ? "bg-blue-600/20 text-white" : "hover:bg-white/5 hover:text-white",
                )}
              >
                <n.icon className="h-4 w-4" aria-hidden />
                {n.label}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-white/10 p-4">
        <p className="truncate text-sm font-medium text-white">{user.name}</p>
        <p className="truncate text-xs text-slate-400">{user.email}</p>
        <div className="mt-2 flex items-center justify-between">
          <Badge tone="blue">{titleCase(user.role)}</Badge>
          <button
            className="flex cursor-pointer items-center gap-1 text-xs text-slate-300 hover:text-white"
            onClick={async () => {
              await api("/api/auth/logout", { method: "POST" });
              router.replace("/login");
              router.refresh();
            }}
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden /> Sign out
          </button>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_1fr]">
      <aside className="sticky top-0 hidden h-screen lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/60" onClick={() => setOpen(false)} />
          <div className="relative h-full w-64">{sidebar}</div>
        </div>
      )}
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:px-8">
          <button
            className="cursor-pointer rounded-md p-1.5 hover:bg-slate-100 lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          {isDemo && (
            <span
              className="flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900"
              title="Shopify/Stripe/LLM are running against local mock providers"
            >
              <FlaskConical className="h-3.5 w-3.5" aria-hidden /> Demo mode
              <span className="hidden font-normal sm:inline">
                ·{" "}
                {[demo.shopify && "Shopify", demo.stripe && "Stripe", demo.llm && "AI rules engine"]
                  .filter(Boolean)
                  .join(", ")}{" "}
                mocked
              </span>
            </span>
          )}
        </header>
        <main className="mx-auto max-w-[96rem] p-4 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
