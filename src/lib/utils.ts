import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatMoney(cents: number, currency = "USD", locale = "en-US"): string {
  const digits = ["JPY", "KRW"].includes(currency) ? 0 : 2;
  const value = digits === 0 ? cents : cents / 100;
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(value);
}

export function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export function daysBetween(a: Date, b: Date): number {
  return Math.floor((b.getTime() - a.getTime()) / 86_400_000);
}

/** Mask a payment reference, e.g. pi_3Nabcdef123 -> pi_3N••••••f123 */
export function maskRef(ref: string | null | undefined): string {
  if (!ref) return "—";
  if (ref.length <= 10) return ref;
  return `${ref.slice(0, 5)}••••••${ref.slice(-4)}`;
}
