import Link from "next/link";
import { RotateCcw } from "lucide-react";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4">
          <Link href="/returns" className="flex items-center gap-2 font-semibold text-slate-900">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-700 text-white">
              <RotateCcw className="h-4 w-4" aria-hidden />
            </span>
            ReturnFlow AI
          </Link>
          <Link href="/" className="text-sm text-slate-600 hover:text-slate-900">
            Help center
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8 sm:py-12">{children}</main>
      <footer className="mx-auto max-w-3xl px-4 pb-10 text-xs text-slate-600">
        <p>
          Your information is used only to process this request and is retained according to our privacy
          policy. Requests are reviewed by our team.
        </p>
      </footer>
    </div>
  );
}
