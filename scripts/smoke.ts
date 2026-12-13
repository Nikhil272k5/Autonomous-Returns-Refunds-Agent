/* eslint-disable @typescript-eslint/no-explicit-any -- ad-hoc JSON in a throwaway smoke script */
/* End-to-end HTTP smoke test against a running server: node node_modules/tsx/dist/cli.mjs scripts/smoke.ts */
const BASE = process.env.SMOKE_URL ?? "http://127.0.0.1:3100";
const PW = "DemoPassword123!";

class Client {
  cookie = "";
  async req(path: string, init: { method?: string; json?: unknown } = {}) {
    const res = await fetch(BASE + path, {
      method: init.method ?? "GET",
      redirect: "manual",
      headers: {
        ...(init.json !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
      },
      body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    const text = await res.text();
    let body: any = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    return { status: res.status, body };
  }
  async login(email: string) {
    const r = await this.req("/api/auth/login", { method: "POST", json: { email, password: PW } });
    if (r.status !== 200) throw new Error(`login ${email} -> ${r.status}`);
  }
}

let failed = 0;
const check = (name: string, ok: boolean, extra?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + JSON.stringify(extra)}`);
  if (!ok) failed++;
};

async function main() {
  const anon = new Client();
  check("health", (await anon.req("/api/health")).status === 200);
  check("anonymous /api/cases is 401", (await anon.req("/api/cases")).status === 401);
  check("anonymous /dashboard redirects", [307, 308, 302].includes((await anon.req("/dashboard")).status));

  // Customer portal: lookup + create a case
  const lookup = await anon.req("/api/returns/lookup-order", {
    method: "POST",
    json: { orderNumber: "1020", email: "wrong@example.com" },
  });
  check("lookup with wrong email fails generically", lookup.status === 404, lookup);

  const mgr = new Client();
  await mgr.login("manager@refundops.local");
  const agent = new Client();
  await agent.login("agent@refundops.local");
  const admin = new Client();
  await admin.login("admin@refundops.local");

  const list = await mgr.req("/api/cases?pageSize=100");
  check("manager lists cases", list.status === 200 && list.body.total >= 15, list.body?.total);
  const pending = list.body.items.find(
    (c: any) =>
      c.status === "PENDING_HUMAN_APPROVAL" &&
      c.riskLevel === "LOW" &&
      ["APPROVE", "PARTIAL_APPROVE"].includes(c.aiDecision),
  );
  if (!pending) {
    console.log("no low-risk APPROVE pending case found; skipping approval flow");
    process.exit(failed ? 1 : 0);
  }

  const detail = await mgr.req(`/api/cases/${pending.id}`);
  check(
    "case detail loads with assessment",
    detail.status === 200 && detail.body.case.assessments.length > 0,
  );
  const amount = detail.body.case.assessments[0].recommendedRefundAmount;

  const denied = await agent.req(`/api/cases/${pending.id}/approve`, {
    method: "POST",
    json: { confirmed: true },
  });
  check("support agent cannot approve (403)", denied.status === 403, denied);

  const noConfirm = await mgr.req(`/api/cases/${pending.id}/approve`, {
    method: "POST",
    json: { confirmed: false },
  });
  check("approve without confirmation rejected (422)", noConfirm.status === 422, noConfirm);

  const tooMuch = await mgr.req(`/api/cases/${pending.id}/approve`, {
    method: "POST",
    json: { confirmed: true, amount: 99_999_99, modifiedAmountReason: "x" },
  });
  check("amount over maximum rejected", tooMuch.status >= 400 && tooMuch.status < 500, tooMuch);

  const ok = await mgr.req(`/api/cases/${pending.id}/approve`, {
    method: "POST",
    json: { confirmed: true, amount, note: "Smoke test approval" },
  });
  check("manager approves and refund executes", ok.status === 200 && ok.body.execution?.ok === true, ok);

  const again = await mgr.req(`/api/cases/${pending.id}/approve`, {
    method: "POST",
    json: { confirmed: true, amount },
  });
  check("second approval blocked (no duplicate refund)", again.status >= 400 && again.status < 500, again);

  const after = await mgr.req(`/api/cases/${pending.id}`);
  const succeeded = after.body.case.stripeRefunds.filter((r: any) => r.status === "SUCCEEDED");
  check(
    "case REFUNDED with exactly one Stripe refund",
    after.body.case.status === "REFUNDED" && succeeded.length === 1,
    { status: after.body.case.status, n: succeeded.length },
  );

  const audit = await admin.req(`/api/audit-logs?entityId=${pending.id}&pageSize=100`);
  const corr = (await mgr.req(`/api/audit-logs?action=STRIPE_REFUND_RESPONSE&pageSize=5`)).body.logs;
  const actions = new Set([...audit.body.logs.map((l: any) => l.action), ...corr.map((l: any) => l.action)]);
  check(
    "audit trail contains approval + stripe + email",
    ["REFUND_APPROVED", "STRIPE_REFUND_REQUESTED", "STRIPE_REFUND_RESPONSE", "CUSTOMER_EMAIL_SENT"].every(
      (a) => actions.has(a),
    ),
    [...actions],
  );

  const pubTok = (await admin.req(`/api/cases/${pending.id}`)).body.case.publicTrackingToken;
  const pub = await anon.req(`/api/returns/cases/${pubTok}`);
  const leaked = JSON.stringify(pub.body).match(
    /riskLevel|riskScore|internalReviewerNotes|reasoningSummary|confidenceScore/,
  );
  check("public tracking exposes no AI/risk fields", pub.status === 200 && !leaked, leaked);

  const policies = await agent.req("/api/policies", {
    method: "POST",
    json: { name: "x", structuredRules: {} },
  });
  check("support agent cannot create policies", policies.status === 403, policies.status);
  const pub2 = await mgr.req("/api/policies/does-not-matter/publish", { method: "POST", json: {} });
  check("manager cannot publish policies", pub2.status === 403, pub2.status);

  console.log(failed ? `\n${failed} check(s) failed` : "\nAll smoke checks passed");
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
