import { expect, test } from "@playwright/test";
import { caseIdFor, loginAs, submitReturn } from "./helpers";

/**
 * Seeded orders used (see prisma/seed.ts): 1019 (Abigail Hughes, delivered 21 days ago) for the happy path,
 * 1024 (Olivia Bennett, delivered 55 days ago) for the out-of-window case. Cases 1008 (HIGH risk) and 1004
 * (prompt-injection text) are seeded as PENDING_HUMAN_APPROVAL.
 */
test.describe.serial("returns & refunds: end-to-end", () => {
  let caseNumber = "";
  let caseId = "";
  let trackUrl = "";

  test("1. customer looks up an order and submits a return request", async ({ page }) => {
    await page.goto("/returns");
    // Wrong e-mail never reveals whether the order exists.
    await page.getByLabel("Order number").fill("1019");
    await page.getByLabel("Email address").fill("nobody@example.com");
    await page.getByRole("button", { name: "Find order" }).click();
    await expect(page.getByText(/could not find an order/i)).toBeVisible();

    ({ caseNumber, trackUrl } = await submitReturn(page, {
      order: "1019",
      email: "abigail.hughes@example.com",
      reason: "CHANGED_MIND",
      description: "Colour is different than expected.",
    }));
    expect(caseNumber).toMatch(/^RF-\d{4}-/);

    await page.goto(trackUrl);
    await expect(page.getByRole("heading", { name: caseNumber })).toBeVisible();
    await expect(page.getByText("Received").first()).toBeVisible();
  });

  test("2. support agent opens the case and runs the AI analysis", async ({ page }) => {
    await loginAs(page, "agent");
    caseId = await caseIdFor(page.request, caseNumber);
    await page.goto(`/dashboard/cases/${caseId}`);
    // Submitting a case already triggers an automatic assessment; re-running is always allowed.
    await page.getByRole("button", { name: /(Re-run|Run) AI assessment/ }).click();
    await expect(page.getByText("Pending Approval").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "View workflow trace" })).toBeVisible();
  });

  test("7. support agent cannot approve a refund (UI hidden, API forbidden)", async ({ page }) => {
    await loginAs(page, "agent");
    await page.goto(`/dashboard/cases/${caseId}`);
    await expect(page.getByRole("button", { name: "Approve recommendation" })).toHaveCount(0);
    await expect(page.getByText(/Only managers and administrators can approve/)).toBeVisible();
    const res = await page.request.post(`/api/cases/${caseId}/approve`, { data: { confirmed: true } });
    expect(res.status()).toBe(403);
  });

  test("3-6. manager approves; Stripe refund is created exactly once; case is Refunded; customer is notified", async ({
    page,
  }) => {
    await loginAs(page, "manager");
    await page.goto(`/dashboard/cases/${caseId}`);
    await page.getByRole("button", { name: "Approve recommendation" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Original payment");
    await expect(dialog).toContainText("Stripe payment intent");
    await expect(dialog).toContainText(/trigger a Stripe refund/i);
    const confirm = dialog.getByRole("button", { name: /Confirm & issue refund/ });
    await expect(confirm).toBeDisabled(); // needs the explicit confirmation checkbox
    await dialog.getByRole("checkbox", { name: /I confirm that I reviewed this refund/ }).check();
    const note = dialog.getByLabel(/Approval note/);
    if (await note.count()) await note.fill("Verified order and policy; approving.");
    await confirm.click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });

    await expect(page.getByText("Refunded").first()).toBeVisible();
    const detail = await (await page.request.get(`/api/cases/${caseId}`)).json();
    expect(detail.case.status).toBe("REFUNDED");
    expect(
      detail.case.stripeRefunds.filter((r: { status: string }) => r.status === "SUCCEEDED"),
    ).toHaveLength(1);

    // Customer-facing tracking shows Refunded and nothing internal.
    await page.goto(trackUrl);
    await expect(page.getByText(/Your refund of/)).toBeVisible();
    const html = await page.content();
    expect(html).not.toMatch(/risk|confidence|internal note|reasoning/i);

    // A "refund issued" message was written through the mock e-mail provider.
    expect(
      detail.case.messages.some(
        (m: { direction: string; body: string }) => m.direction === "OUTBOUND" && /refund/i.test(m.body),
      ),
    ).toBeTruthy();
  });

  test("9. a duplicate refund cannot be executed", async ({ page }) => {
    await loginAs(page, "admin");
    const approve = await page.request.post(`/api/cases/${caseId}/approve`, { data: { confirmed: true } });
    expect(approve.status()).toBeGreaterThanOrEqual(400);
    const retry = await page.request.post(`/api/cases/${caseId}/retry-processing`);
    expect(retry.status()).toBeGreaterThanOrEqual(400);
    const detail = await (await page.request.get(`/api/cases/${caseId}`)).json();
    expect(
      detail.case.stripeRefunds.filter((r: { status: string }) => r.status === "SUCCEEDED"),
    ).toHaveLength(1);
  });

  test("8. an out-of-window request is recommended for rejection or manual review", async ({ page }) => {
    await submitReturn(page, { order: "1024", email: "olivia.bennett@example.com", reason: "CHANGED_MIND" });
    const caseNo = (await page.locator("strong.font-mono").innerText()).trim();
    await loginAs(page, "manager");
    const id = await caseIdFor(page.request, caseNo);
    const analyze = await page.request.post(`/api/cases/${id}/analyze`);
    expect(analyze.ok()).toBeTruthy();
    const detail = await (await page.request.get(`/api/cases/${id}`)).json();
    const a = detail.case.assessments[0];
    expect(["REJECT", "MANUAL_REVIEW"]).toContain(a.decision);
    await page.goto(`/dashboard/cases/${id}`);
    await expect(page.getByText(/return window/i).first()).toBeVisible();
  });

  test("10. a high-risk refund is escalated: warning, risk acknowledgement and note are mandatory", async ({
    page,
  }) => {
    await loginAs(page, "manager");
    const list = await (await page.request.get("/api/cases?risk=HIGH&status=PENDING_HUMAN_APPROVAL")).json();
    expect(list.items.length).toBeGreaterThan(0);
    await page.goto(`/dashboard/cases/${list.items[0].id}`);
    await page.getByRole("button", { name: /Approve recommendation/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(/risk/i);
    await dialog.getByRole("checkbox", { name: /I confirm that I reviewed this refund/ }).check();
    await expect(dialog.getByRole("button", { name: /Confirm & issue refund/ })).toBeDisabled();
  });
});

test("login page, dashboard overview and RBAC redirect", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill("manager@refundops.local");
  await page.getByLabel("Password").fill("DemoPassword123!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText("Approved refund amount")).toBeVisible();
  await page.goto("/dashboard/audit-logs");
  await expect(page.getByRole("heading", { name: /audit/i }).first()).toBeVisible();
});
