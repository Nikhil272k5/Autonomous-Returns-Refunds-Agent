"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldError, Input, Label } from "@/components/ui/input";
import { api } from "@/lib/client-api";

const schema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(1, "Enter your password"),
});

function LoginForm() {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });

  async function onSubmit(v: z.infer<typeof schema>) {
    setError(null);
    try {
      await api("/api/auth/login", { method: "POST", json: v });
      // Only allow same-site relative redirects (open-redirect protection).
      router.replace(next && next.startsWith("/dashboard") ? next : "/dashboard");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed");
    }
  }

  const fill = (email: string) => {
    setValue("email", email);
    setValue("password", "DemoPassword123!");
  };

  return (
    <div className="bg-navy-950 flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2 text-white">
          <ShieldCheck className="h-7 w-7 text-blue-400" aria-hidden />
          <span className="text-xl font-semibold">RefundOps AI</span>
        </div>
        <Card>
          <CardContent>
            <h1 className="text-lg font-semibold">Sign in to the operations dashboard</h1>
            <form onSubmit={handleSubmit(onSubmit)} className="mt-4 space-y-4" noValidate>
              <div>
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  {...register("email")}
                  aria-invalid={!!errors.email}
                />
                <FieldError message={errors.email?.message} />
              </div>
              <div>
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  {...register("password")}
                  aria-invalid={!!errors.password}
                />
                <FieldError message={errors.password?.message} />
              </div>
              {error && (
                <p role="alert" className="text-sm font-medium text-red-700">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" loading={isSubmitting}>
                Sign in
              </Button>
            </form>
            <div className="mt-5 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              <p className="mb-2 font-semibold">Demo mode — quick fill (password: DemoPassword123!)</p>
              <div className="flex flex-wrap gap-2">
                {[
                  ["Admin", "admin@refundops.local"],
                  ["Manager", "manager@refundops.local"],
                  ["Support agent", "agent@refundops.local"],
                  ["Viewer", "viewer@refundops.local"],
                ].map(([l, e]) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => fill(e)}
                    className="cursor-pointer rounded-full border border-slate-300 bg-white px-3 py-1 font-medium hover:bg-slate-100"
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
