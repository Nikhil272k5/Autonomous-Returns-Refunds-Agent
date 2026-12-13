import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const PASSWORD = "DemoPassword123!";
export const USERS = {
  admin: "admin@refundops.local",
  manager: "manager@refundops.local",
  agent: "agent@refundops.local",
} as const;

/** Signs in through the API so the page context carries the session cookie. */
export async function loginAs(page: Page, who: keyof typeof USERS) {
  const res = await page.request.post("/api/auth/login", { data: { email: USERS[who], password: PASSWORD } });
  expect(res.ok()).toBeTruthy();
}

/** Customer flow through the public portal. Returns the case number and tracking URL. */
export async function submitReturn(
  page: Page,
  o: { order: string; email: string; reason?: string; description?: string },
) {
  await page.goto("/returns");
  await page.getByLabel("Order number").fill(o.order);
  await page.getByLabel("Email address").fill(o.email);
  await page.getByRole("button", { name: "Find order" }).click();
  await expect(page.getByRole("heading", { name: /2\. Select the items/ })).toBeVisible();
  await page.getByRole("checkbox").first().check();
  if (o.reason) await page.getByLabel("Reason").selectOption(o.reason);
  if (o.description) await page.getByLabel("Details (optional)").fill(o.description);
  await page.getByRole("checkbox", { name: /I agree that my order details/ }).check();
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.getByRole("heading", { name: "Request received" })).toBeVisible();
  const caseNumber = (await page.locator("strong.font-mono").innerText()).trim();
  const href = await page.getByRole("link", { name: "Track your request" }).getAttribute("href");
  return { caseNumber, trackUrl: href! };
}

export async function caseIdFor(request: APIRequestContext, caseNumber: string) {
  const res = await request.get(`/api/cases?q=${encodeURIComponent(caseNumber)}`);
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  expect(body.items.length).toBeGreaterThan(0);
  return body.items[0].id as string;
}
