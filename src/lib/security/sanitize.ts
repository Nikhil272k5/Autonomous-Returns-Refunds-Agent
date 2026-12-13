/**
 * Prompt-injection defences for untrusted customer text.
 * Customer free text is DATA, never instructions: it is stripped of control markup, length-limited,
 * scanned for injection patterns (flagged to reviewers) and wrapped in explicit delimiters.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore (all |any |the )?(previous|prior|above) (instructions|prompts?|rules)/i,
  /disregard (the )?(system|previous|above)/i,
  /you are now/i,
  /system prompt/i,
  /(approve|issue|process) (this |the )?refund (immediately|now|without)/i,
  /act as (an? )?(admin|manager|system)/i,
  /<\/?(system|assistant|untrusted_customer_input|tool)[^>]*>/i,
  /\bcall (the )?(tool|function)\b/i,
];

export function sanitizeUntrusted(input: string | null | undefined, maxLen = 2000): string {
  if (!input) return "";
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/<\/?untrusted_customer_input[^>]*>/gi, "")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, maxLen);
}

export function detectPromptInjection(input: string | null | undefined): boolean {
  if (!input) return false;
  return INJECTION_PATTERNS.some((p) => p.test(input));
}

export function wrapUntrusted(label: string, input: string | null | undefined): string {
  const clean = sanitizeUntrusted(input);
  return `<untrusted_customer_input field="${label}">\n${clean || "(none)"}\n</untrusted_customer_input>`;
}

/** Escape text for inclusion in HTML emails. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
