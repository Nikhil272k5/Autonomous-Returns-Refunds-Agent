import { env } from "@/lib/env";

/** Optional Slack notification. Never includes customer PII: case number + link only. */
export async function notifySlack(text: string): Promise<boolean> {
  const url = env().SLACK_WEBHOOK_URL;
  if (!url) return false;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(5_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
