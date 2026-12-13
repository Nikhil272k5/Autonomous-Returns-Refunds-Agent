# Demo script

Setup: `npm run db:reset && npm run db:seed && npm run dev`. Open two browser windows: customer (`/returns`) and dashboard (`/login`).

## 3-minute demo

| Time | Do                                                                                                                 | Say                                                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00 | Dashboard overview (manager)                                                                                       | "Returns operations in one place: queue, money at stake, AI agreement rate. Everything here is demo data from mocked Shopify and Stripe."                 |
| 0:25 | Customer window: `/returns`, order `1019`, `abigail.hughes@example.com`, select the hoodie, _Changed mind_, submit | "Customers verify with order number and e-mail. No account is needed, and they get a private tracking link."                                              |
| 1:00 | Case queue: open the new case                                                                                      | "Within seconds the LangGraph agent has fetched the order, applied policy version 2, calculated the refund in code, scored the risk and drafted a reply." |
| 1:25 | AI card: calculation table, policy rules, **View workflow trace**                                                  | "Every number comes from deterministic code. The model only explains. You can see each node of the graph."                                                |
| 1:55 | Switch to the support agent (`agent@refundops.local`): no approve button                                           | "Support can review and escalate, but can't move money."                                                                                                  |
| 2:10 | Manager: **Approve**, show the modal, tick the checkbox, confirm                                                   | "Approval needs an explicit confirmation. Only now does the workflow resume and call Stripe, with an idempotency key."                                    |
| 2:35 | Case shows _Refunded_, audit log page, customer tracking page                                                      | "One refund, a full append-only audit trail, and the customer sees a clean status with no internal details."                                              |
| 2:55 | Close                                                                                                              | "AI investigates, humans decide."                                                                                                                         |

## 5-minute technical walkthrough

1. **Problem and principle (30 s).** Manual returns are slow and inconsistent, and a naive "LLM refunds" agent is dangerous. The design rule is that the AI investigates and a human approves.
2. **Architecture (60 s).** Next.js route handlers sit behind one `route()` wrapper (auth, RBAC, Zod, rate limit, correlation id). Adapters for Shopify, Stripe, mail and LLM each have a mock and a live implementation. Show the Mermaid diagram in `docs/architecture.md`.
3. **LangGraph (75 s).** Walk the 10 nodes in `graph.ts`. Show `interrupt()` in `human_approval` and the Postgres checkpointer. Show that `executeApprovedRefund` isn't in the tool allow-list.
4. **Deterministic core (45 s).** Show `policy-engine` tests and `calculate.ts`. The LLM output is reconciled and can only get more conservative. Then show the amount-cap tests.
5. **Safety under failure (60 s).** In the case queue, open order 1012 (`PROCESSING_FAILED`). Show the audit trail, then retry as a manager. Explain the idempotency key, the atomic claim and the concurrent-approval test (three parallel approvals produce one refund).
6. **Security (30 s).** The audit table trigger (try an UPDATE in psql), webhook signatures, prompt-injection case 1004.
7. **Quality (30 s).** 117 unit and integration tests, 8 Playwright scenarios, CI, Docker. Mention the known limitations honestly.
8. **Roadmap and Q&A (30 s).**

## Scenario cheat sheet

| Show                            | Open       |
| ------------------------------- | ---------- |
| Return required before refund   | order 1014 |
| Out of window, rejected         | order 1002 |
| Damaged with evidence, refunded | order 1003 |
| Prompt-injection text           | order 1004 |
| High risk (repeat refunds)      | order 1008 |
| High value, needs admin         | order 1007 |
| More info needed                | order 1011 |
| Stripe failure                  | order 1012 |
| Approved, not processed         | order 1023 |

## Screenshots to take

1. Dashboard overview (`/dashboard`)
2. Refund case queue with filters (`/dashboard/cases`)
3. AI analysis card with the calculation table (case detail sidebar)
4. Approval modal
5. Policy editor (`/dashboard/policies`)
6. Analytics page
7. Audit logs
8. Workflow trace drawer
9. (Bonus) customer portal and tracking page
