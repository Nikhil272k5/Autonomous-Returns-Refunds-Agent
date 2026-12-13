# Autonomous Returns & Refunds Agent: presentation

## Slide 1: Title

**Autonomous Returns & Refunds Agent**
_AI investigates. Humans decide. Money moves exactly once._
LangGraph, Shopify, Stripe, PostgreSQL, Next.js

## Slide 2: The business problem

- Returns are 10-30% of e-commerce orders, and every one is a policy decision plus a financial transaction.
- Support teams check orders, policies, shipping and payment history by hand, across several tools.
- Mistakes are costly either way: refund abuse and duplicate refunds on one side, unhappy customers on the other.

## Slide 3: Why manual operations are inefficient

- 10-15 minutes per case on tab-switching (Shopify, Stripe, policy docs, e-mail).
- Inconsistent decisions between agents and over time.
- No audit trail of _why_ a refund was approved.
- Slow answers, which means repeat contacts and chargebacks.

## Slide 4: Product vision

A returns desk where an agent does the investigation in seconds and explains itself, and a human spends 30 seconds confirming instead of 15 minutes researching.

- Consistent, policy-versioned decisions
- Deterministic money
- Full explainability and audit

## Slide 5: Key user flow

1. Customer verifies an order (number plus e-mail) and submits a request, optionally with photos.
2. The agent assesses it automatically and pauses at an approval checkpoint.
3. Support reviews and escalates. A manager approves, modifies or rejects.
4. Stripe refund, Shopify tag and note, customer e-mail.
5. Everything lands in the audit log and analytics.

## Slide 6: Architecture overview

Next.js (portal and dashboard, route handlers) -> case service -> LangGraph agent -> typed tools -> Shopify and Stripe adapters (mock or live) -> PostgreSQL (data, checkpoints, append-only audit).
_(Mermaid diagram in `docs/architecture.md`)_

## Slide 7: LangGraph agent workflow

`intake -> fetch order -> fetch policy -> eligibility -> calculate -> risk -> recommendation -> HUMAN INTERRUPT -> execute -> exception handling`

- Typed state, durable Postgres checkpoints
- Strict Zod-validated JSON output
- Trace viewer in the dashboard

## Slide 8: Human-in-the-loop refund safety

- No Stripe code is reachable from the model, and `requiresHumanApproval` is a literal `true`.
- Role gate (manager or admin), amount tiers, confirmation checkbox, risk acknowledgement and a note for risky cases.
- Atomic claim, idempotency key and payment re-validation, so concurrent approvals give one refund.
- Failure leads to `PROCESSING_FAILED`, never a blind retry.

## Slide 9: Shopify and Stripe integration

- Adapters with a real implementation and a realistic mock, selected by env.
- Shopify: order lookup, line items, fulfillment, refunds, tags (`refund-requested`, `-approved`, `-issued`, `-rejected`), webhooks (HMAC).
- Stripe: payment lookup, partial refunds, idempotency, signed webhooks, a second kill switch (`STRIPE_REFUNDS_ENABLED`).

## Slide 10: Policy engine and deterministic calculations

- 16 configurable rules (window, final sale, digital, damage evidence, shipping and tax refunds, restocking fee, thresholds, country rules, chargebacks, duplicates, frequency).
- Hard blockers are separate from soft recommendations.
- The calculator works in integer cents with caps. The LLM can't change an amount, and can only make a decision more conservative.
- Every assessment is tied to a policy version.

## Slide 11: Dashboard and approval workflow

- KPIs, queue (search, 9 filters, bulk assign, CSV), case detail with the AI card, calculation table, rules applied, risk indicators, draft reply and trace.
- Approval modal: customer, order, original payment, refund amount, masked Stripe reference, approver, warning, checkbox.

## Slide 12: Security and compliance

- RBAC on every endpoint, Zod validation, rate limits, signed webhooks.
- Prompt-injection defences: untrusted delimiters, allow-listed tools, no model-controlled permissions.
- Append-only audit (DB trigger), secret redaction, masked payment references.
- Upload allow-list, signed URLs, consent and a retention and anonymization plan.

## Slide 13: Analytics and business impact

- Volume trends, reasons, top returned products, outcome mix, resolution time, approval and rejection rate.
- **AI-vs-human agreement** and the confidence distribution, which are used to decide when to loosen or tighten policy.
- Indicative impact: research time per case falls from about 12 minutes to about 1 minute (illustrative assumption, not measured).

## Slide 14: Technical challenges and solutions

| Challenge                       | Solution                                                            |
| ------------------------------- | ------------------------------------------------------------------- |
| Letting AI near money           | No tool path to Stripe, a human interrupt and an executor-only gate |
| Duplicate refunds under races   | Atomic status claims, a unique idempotency key, a concurrency test  |
| LLM nondeterminism and math     | Deterministic engines, a schema-validated and reconciled output     |
| Prompt injection from customers | Untrusted blocks, a risk signal, no authority granted to text       |
| Demoing without credentials     | Faithful mock Shopify and Stripe and a rules narrator               |

## Slide 15: Roadmap and Q&A

SSO and MFA, S3 and malware scanning, Slack interactive approvals, store credit and exchanges, return labels, policy simulation on historical cases, LLM evaluation harness, OpenTelemetry.
**Questions?**

---

## 3-minute demo script

See [`demo-script.md`](demo-script.md#3-minute-demo).

> "Here's a customer return. The agent has already pulled the order, applied policy v2, and calculated $72.93 with deterministic code, and it needs the item back first. The support agent can't approve. The manager can, but only after confirming. Stripe is called once, the order is tagged, the customer is told, and the audit log shows who decided what, and why."

## 5-minute technical presentation script

**0:00-0:30, Why.** "A returns agent that can issue refunds on its own is a liability. So I built the opposite: an agent that does all the investigation and stops at a human gate."

**0:30-1:30, Architecture.** "Next.js with one route wrapper that enforces auth, RBAC, validation and rate limits. Integrations sit behind interfaces with mock and live implementations. State lives in Postgres, including the LangGraph checkpoints and an append-only audit table."

**1:30-2:45, The graph.** "Ten nodes. Order, policy, eligibility, calculation and risk are tool calls into deterministic code. The model writes the explanation and the customer draft, and its output is validated and reconciled, so it can only make a decision more cautious. Node 8 is a LangGraph `interrupt`: the run is checkpointed and the case becomes Pending Human Approval."

**2:45-3:45, Safety.** "Approval is an atomic state transition plus a unique idempotency key. Three simultaneous approvals produce one refund (there's a test). If Stripe fails we land in Processing Failed, we don't retry blindly, and a manager can retry safely."

**3:45-4:30, Security.** "Customer text is untrusted and delimited, tools are allow-listed, webhooks are signature-verified, the audit table rejects UPDATE and DELETE at the database level, and customers only ever see a whitelisted status DTO."

**4:30-5:00, Quality and honesty.** "117 unit and integration tests, 8 Playwright scenarios, CI and Docker. Live Shopify and Stripe paths are written to spec but only mock paths were exercised in tests. Auth is demo-grade, and the OIDC swap is documented."

## Suggested screenshots

1. Dashboard overview
2. Refund case queue
3. AI analysis card
4. Approval modal
5. Policy editor
6. Analytics page
7. Audit logs
8. Workflow trace
