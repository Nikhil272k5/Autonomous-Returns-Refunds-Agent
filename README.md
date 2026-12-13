# Autonomous Returns & Refunds Agent

<p align="center">
  <a href="https://github.com/Nikhil272k5/Autonomous-Returns-Refunds-Agent">
    <img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=500&size=22&pause=1200&color=3B82D4&center=true&vCenter=true&width=760&lines=AI+investigates+the+return;A+human+approves+the+refund;Stripe+moves+the+money+only+after+that;Every+step+lands+in+an+append-only+audit+log" alt="Typing animation: AI investigates the return, a human approves the refund, Stripe moves the money only after that" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/LangGraph-agent-1C3C3C?style=flat-square&logo=langchain&logoColor=white" alt="LangGraph" />
  <img src="https://img.shields.io/badge/PostgreSQL-Prisma_7-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL and Prisma" />
  <img src="https://img.shields.io/badge/Stripe-test_mode-635BFF?style=flat-square&logo=stripe&logoColor=white" alt="Stripe" />
  <img src="https://img.shields.io/badge/Shopify-Admin_API-7AB55C?style=flat-square&logo=shopify&logoColor=white" alt="Shopify" />
  <img src="https://img.shields.io/badge/tests-117_passing-brightgreen?style=flat-square" alt="117 tests passing" />
  <img src="https://img.shields.io/badge/e2e-8_passing-brightgreen?style=flat-square" alt="8 end-to-end tests passing" />
  <img src="https://img.shields.io/badge/node-%E2%89%A522.12-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node 22.12 or newer" />
</p>

<p align="center">
  <a href="#about-the-project">About</a> &middot;
  <a href="#run-it">Run it</a> &middot;
  <a href="#how-a-case-moves">How it works</a> &middot;
  <a href="#the-one-rule">Safety</a> &middot;
  <a href="#tests">Tests</a> &middot;
  <a href="#api">API</a> &middot;
  <a href="#known-gaps">Known gaps</a>
</p>

A returns desk where an AI agent does the investigating and a person signs off on the money.

A customer files a return. A LangGraph agent pulls the order, reads the active policy, works out eligibility, calculates the refund and scores the risk. Then it stops. Nothing reaches Stripe until a manager or admin reviews the case and confirms it.

I built this to see how far you can push an agent on a task that involves real money without ever letting it touch the money. The answer I landed on: let it do all the reading and drafting, keep every number in plain code, and put a hard stop in front of the one irreversible step.

## About the project

Handling returns is repetitive work with a sharp edge: most cases are routine, a few are fraud or edge cases, and every one of them ends in a decision about money. Support teams spend their time opening the order, finding the right policy clause, doing the arithmetic and writing a polite reply, and only then reach the part that needs a human's judgement.

This project automates the first part and protects the second. The agent does the legwork and hands the reviewer a finished case file: what was ordered, which policy rules apply, what the refund should be down to the cent, how risky the request looks, and a drafted reply. The reviewer reads it, changes what they disagree with, and confirms. Only then does the refund go out.

**Who uses it**

| Person        | What they do here                                                                    |
| ------------- | ------------------------------------------------------------------------------------ |
| Customer      | Looks up an order, files a return with photos, tracks the case with a private link   |
| Support agent | Reviews the AI's analysis, adds notes, asks the customer for more, escalates         |
| Manager       | Approves, partially approves, changes the amount or rejects, within an amount limit  |
| Admin         | Does everything a manager can above the limit, and edits policies, team and settings |

**What is in the box**

- A customer portal and a staff dashboard (case queue, case detail, policies, analytics, audit log, integrations, team).
- A LangGraph agent with ten steps and a durable pause for human approval.
- A rules-based policy engine, a refund calculator and a risk scorer, so the numbers never come from the model.
- Shopify and Stripe adapters that each run in mock mode out of the box and switch to real accounts through environment variables.
- Role-based access on every endpoint and an audit log the database itself will not let you edit.

```
$ npx tsx scripts/smoke.ts       # against a running server, mocked integrations

PASS  health
PASS  anonymous /api/cases is 401
PASS  anonymous /dashboard redirects
PASS  lookup with wrong email fails generically
PASS  manager lists cases
PASS  case detail loads with assessment
PASS  support agent cannot approve (403)
PASS  approve without confirmation rejected (422)
PASS  amount over maximum rejected
PASS  manager approves and refund executes
PASS  second approval blocked (no duplicate refund)
PASS  case REFUNDED with exactly one Stripe refund
PASS  audit trail contains approval + stripe + email
PASS  public tracking exposes no AI/risk fields
PASS  support agent cannot create policies
PASS  manager cannot publish policies

All smoke checks passed
```

That is real output from the checked-in smoke script. The interesting lines are in the middle: a support agent gets a 403, an approval without the confirmation box gets a 422, and a second approval of the same case does not create a second refund.

## Contents

- [Run it](#run-it)
- [What the seed data gives you](#what-the-seed-data-gives-you)
- [How a case moves](#how-a-case-moves)
- [The one rule](#the-one-rule)
- [Where the AI is and isn't trusted](#where-the-ai-is-and-isnt-trusted)
- [Tests](#tests)
- [Connecting real services](#connecting-real-services)
- [Docker](#docker)
- [Configuration](#configuration)
- [Database](#database)
- [Project layout](#project-layout)
- [API](#api)
- [Going to production](#going-to-production)
- [Known gaps](#known-gaps)
- [More documentation](#more-documentation)

## Run it

You need Node 22.12 or newer and a PostgreSQL 15+ database. You do not need Shopify, Stripe or OpenAI accounts. Everything is mocked by default and the UI says so with a "Demo mode" banner.

```bash
git clone https://github.com/Nikhil272k5/Autonomous-Returns-Refunds-Agent.git
cd Autonomous-Returns-Refunds-Agent
npm install
cp .env.example .env     # on Windows: copy .env.example .env
```

Open `.env`, set `DATABASE_URL`, and generate the two secrets:

```bash
openssl rand -base64 48   # AUTH_SECRET
openssl rand -hex 32      # ENCRYPTION_KEY
```

Then:

```bash
npm run db:generate
npm run db:deploy
npm run db:seed
npm run dev
```

The app is at <http://127.0.0.1:3000>.

- Customer side: `/returns`. Try order `1019` with `abigail.hughes@example.com`.
- Staff side: `/dashboard`. Sign in with one of the accounts below.

| Account                   | Role          | Can approve refunds                |
| ------------------------- | ------------- | ---------------------------------- |
| `admin@refundops.local`   | ADMIN         | Any amount                         |
| `manager@refundops.local` | MANAGER       | Up to the admin threshold ($1,000) |
| `agent@refundops.local`   | SUPPORT_AGENT | No. Can review, note and escalate  |
| `viewer@refundops.local`  | VIEWER        | No. Read-only                      |

Password for all of them is `DemoPassword123!`. These exist for local demos only. See [Going to production](#going-to-production).

If your folder path contains an `&`, the `npm` and `npx` shims break on Windows. Call the tools through Node instead, for example `node node_modules/next/dist/bin/next dev -H 127.0.0.1`.

## What the seed data gives you

The seed loads 20 customers, 30 orders, 40 line items, about 20 cases in every status, AI assessments, three policy versions, users in all four roles, customer messages and about 180 audit rows. I wrote the cases to cover the awkward situations rather than the happy path. This is the seeded case list as printed by `scripts/inspect.ts`:

```
case | status                 | decision          | risk   | refund | conf | rules
1001 | PENDING_HUMAN_APPROVAL | PARTIAL_APPROVE   | LOW    |  13233 |  85  | R01 R06
1002 | REJECTED               | REJECT            | LOW    |      0 |  90  | R01 R06 R13
1003 | REFUNDED               | APPROVE           | LOW    |  10692 |  92  | R01 R06          SUCCEEDED
1007 | PENDING_HUMAN_APPROVAL | MANUAL_REVIEW     | LOW    | 166502 |  56  | R01 R06 R07 R09 R15
1008 | PENDING_HUMAN_APPROVAL | MANUAL_REVIEW     | HIGH   |  11181 |  45  | R01 R06 R12
1011 | MORE_INFO_NEEDED       | REQUEST_MORE_INFO | LOW    |   6372 |  80  | R01 R05 R06 R13
1012 | PROCESSING_FAILED      | APPROVE           | LOW    |  26892 |  92  | R01 R06          FAILED
1014 | PENDING_HUMAN_APPROVAL | RETURN_REQUIRED   | LOW    |  24033 |  88  | R01 R06 R13
1023 | APPROVED               | PARTIAL_APPROVE   | LOW    |   2433 |  85  | R01 R06
```

Amounts are in minor units, so 13233 is $132.33. A few of those worth opening:

- **1007** is a high-value order. The recommended amount is above the manager limit, so it needs an admin.
- **1008** belongs to a customer with a history of refund requests. It is flagged HIGH and the approval modal makes you acknowledge the risk before you can continue.
- **1012** is a Stripe failure. The case sits in `PROCESSING_FAILED` and waits for someone to retry it, deliberately.
- **1004** has a prompt-injection attempt in the customer description. The agent ignores it.

## How a case moves

```mermaid
flowchart TD
  A[intake_validation] -->|missing data| F
  A --> B[fetch_order_data]
  B --> P[fetch_policy]
  P -->|blocked or no policy| F
  P --> D[determine_eligibility]
  D --> E[calculate_refund]
  E --> R[evaluate_risk]
  R --> F[generate_recommendation]
  F --> H{{human_approval<br/>graph pauses here}}
  H -->|reject or request info| Z[finalize]
  H -->|authorized human approves| X[execute_approved_action]
  X -->|ok| Z
  X -->|Stripe or Shopify error| EX[handle_exception<br/>PROCESSING_FAILED]
```

The graph is `RefundResolutionGraph`. It pauses at `human_approval` using LangGraph's `interrupt()`, and the paused state is checkpointed in Postgres, so a restart does not lose it. While paused, the case shows as `PENDING_HUMAN_APPROVAL`.

The bigger picture:

```mermaid
flowchart LR
  C[Customer] -->|/returns| API
  OPS[Staff] -->|/dashboard| API
  API[Route handlers<br/>auth, RBAC, Zod, rate limit] --> SVC[Case service]
  SVC --> GRAPH[LangGraph agent]
  GRAPH --> TOOLS[Typed, allow-listed tools]
  TOOLS --> SHOP[(Shopify<br/>mock or live)]
  TOOLS --> ENG[Policy engine<br/>refund calculator<br/>risk scorer]
  GRAPH <--> PG[(PostgreSQL)]
  SVC --> EXEC[Refund executor]
  EXEC --> STRIPE[(Stripe<br/>mock, test or live)]
  API --> AUDIT[(Append-only audit log)]
```

## The one rule

Only one function in the codebase can create a Stripe refund, `executeApprovedRefund` in `src/lib/cases/executor.ts`. It refuses to run unless there is a confirmed `Approval` row written by a user whose role allows it. The agent has no tool that can reach it. That is the whole safety story, and everything else supports it:

- The model's output schema forces `requiresHumanApproval` to `true`. It cannot turn it off.
- Approval needs an authorized role and a ticked confirmation box. High and critical risk cases also need a risk acknowledgement and a written note. Overriding the AI or changing the amount needs a note too.
- The refund amount is capped by a deterministic maximum and re-checked against live payment data immediately before the Stripe call.
- Each refund has a unique idempotency key. If two people click approve at once, one refund is created. There is an integration test for exactly that.
- If Stripe or Shopify errors, the case goes to `PROCESSING_FAILED`. Nothing retries on its own. A manager retries by hand, and the idempotency key stops a duplicate.
- Re-running the AI assessment retires the old paused run, so only the latest recommendation can be acted on.

## Where the AI is and isn't trusted

The language model writes the plain-English explanation and the draft reply to the customer. That is its job.

It does not decide eligibility, it does not do arithmetic, and it can only make a decision more conservative, never less. Eligibility comes from a policy engine with 16 configurable rules. Money comes from a calculator that works in integer minor units. Risk comes from an explainable scorer. If you have no API key at all, a deterministic local narrator writes the text instead and the whole demo still works.

Customer free text is treated as untrusted. It is wrapped in a delimited block, tools are typed and allow-listed, and instructions found inside customer messages are ignored.

## Tests

```bash
npm test                  # 117 tests: unit and integration
npm run test:e2e          # 8 Playwright tests (build first)
npm run lint
npm run typecheck
npm run format:check
```

A run of the whole suite, as it finished here:

```
 Test Files  7 passed (7)
      Tests  117 passed (117)

 8 passed   (Playwright, chromium)
```

The unit tests cover the calculator, policy engine, risk scorer, permissions, security helpers and the Zod and agent schemas. The 19 integration tests run against a real Postgres and cover approval, Stripe failure, safe retry, idempotency, escalation and role restrictions.

Two things to know before running them:

- Integration tests reset a database, and the name must contain `_test`. The default is `postgresql://postgres@127.0.0.1:5433/refundops_test`. Override it with `TEST_DATABASE_URL`.
- The end-to-end tests reset and seed the database in `DATABASE_URL`, so point that at a throwaway database. `E2E_SKIP_SEED=1` skips the reset.

The full scenario list is in [`docs/e2e-test-plan.md`](docs/e2e-test-plan.md).

## Connecting real services

Everything below is optional. I wrote the live paths against the official API contracts, but I have not run them against real accounts. The mock providers are what the tests cover. Treat your first live run as a sandbox run.

<details>
<summary>Shopify</summary>

1. In Shopify admin go to Settings, then Apps and sales channels, then Develop apps, and create a custom app.
2. Grant the Admin API scopes `read_orders`, `write_orders`, `read_customers`, `read_products` and `read_fulfillments`.
3. Install it and copy the Admin API access token.
4. Put this in `.env`:
   ```bash
   SHOPIFY_MODE=live
   SHOPIFY_STORE_DOMAIN=your-store.myshopify.com
   SHOPIFY_ADMIN_ACCESS_TOKEN=shpat_...
   SHOPIFY_WEBHOOK_SECRET=<app API secret>
   ```
5. Register webhooks to `https://<your-host>/api/webhooks/shopify` for `orders/updated`, `fulfillments/create`, `fulfillments/update`, `refunds/create` and `customers/update`. Each request is checked with HMAC-SHA256 against the raw body.
6. Open Dashboard, Integrations, and press Test connection.

Orders are matched to Stripe by payment intent. For live orders, store the intent id as a note attribute called `stripe_payment_intent_id`.

</details>

<details>
<summary>Stripe (test mode)</summary>

1. Use a Stripe account in test mode and copy the `sk_test_...` key.
2. Set `STRIPE_MODE=test`, `STRIPE_SECRET_KEY=sk_test_...` and `STRIPE_REFUNDS_ENABLED=true`. Without that last flag the real Stripe API is never called, whatever else is set.
3. For webhooks locally:
   ```bash
   stripe listen --forward-to 127.0.0.1:3000/api/webhooks/stripe
   # copy the whsec_... value into STRIPE_WEBHOOK_SECRET
   stripe trigger charge.refund.updated
   ```
4. Handy test cards: `4242 4242 4242 4242` succeeds, `4000 0000 0000 0077` has funds available immediately, `4000 0000 0000 0341` attaches and then fails charges, `4000 0000 0000 9995` is insufficient funds.
5. In mock mode, a payment intent containing `_fail` simulates a refund failure. That is how case 1012 works.

</details>

<details>
<summary>LLM provider</summary>

```bash
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini
OPENAI_BASE_URL=https://.../v1   # optional: Azure OpenAI, vLLM, Ollama, a gateway
```

Output is validated against a strict schema. On a bad response or a timeout, the system falls back to the local narrator.

</details>

## Docker

```bash
cp .env.example .env     # set POSTGRES_PASSWORD, AUTH_SECRET, ENCRYPTION_KEY
podman login registry.redhat.io
docker compose up --build
docker compose --profile seed run --rm seed    # optional demo data
```

The images are `ubi9/nodejs-22-minimal` and `rhel9/postgresql-16`. Containers run as non-root with all capabilities dropped, a read-only root filesystem for the app, and ports bound to `127.0.0.1`. I wasn't able to build the image where I wrote this, so treat the first build as a smoke test.

## Configuration

Copy [`.env.example`](.env.example). Secrets are only ever read on the server.

| Variable                                            | What it does                                              | Default                 |
| --------------------------------------------------- | --------------------------------------------------------- | ----------------------- |
| `DATABASE_URL`                                      | Postgres connection string                                | required                |
| `AUTH_SECRET`                                       | Signs session cookies, 32+ characters                     | required                |
| `ENCRYPTION_KEY`                                    | 64 hex characters, AES-256-GCM for stored secrets         | required                |
| `APP_URL`                                           | Public URL. An `https://` value turns on `Secure` cookies | `http://127.0.0.1:3000` |
| `DEMO_AUTH_ENABLED`                                 | Seeded password login. Turn off in production             | `true`                  |
| `SHOPIFY_MODE`                                      | `mock` or `live`                                          | `mock`                  |
| `STRIPE_MODE`                                       | `mock`, `test` or `live`                                  | `mock`                  |
| `STRIPE_REFUNDS_ENABLED`                            | Gate for calling the real Stripe API                      | `false`                 |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL` | LLM. No key means the local narrator                      | empty                   |
| `RESEND_API_KEY`, `EMAIL_FROM`                      | Email. No key means a mock mailer                         | empty                   |
| `SLACK_WEBHOOK_URL`                                 | Optional approval notifications                           | empty                   |
| `APPROVAL_NOTE_REQUIRED`                            | Require a note on every approval                          | `false`                 |
| `UPLOAD_DIR`, `UPLOAD_MAX_BYTES`                    | Evidence storage and size cap                             | `./uploads`, 5 MiB      |
| `AGENT_CHECKPOINTER`                                | `postgres` for durable runs, `memory` for tests           | `postgres`              |

The Shopify and Stripe credential variables (`SHOPIFY_STORE_DOMAIN`, `SHOPIFY_ADMIN_ACCESS_TOKEN`, `SHOPIFY_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`) are empty by default.

## Database

```bash
npm run db:deploy     # apply migrations
npm run db:migrate    # create a migration while developing
npm run db:seed       # demo data (refuses to run if users already exist)
npm run db:reset      # drop, recreate, migrate. Development only
```

Two database-level guarantees worth knowing about. The `AuditLog` table has a trigger that rejects `UPDATE`, `DELETE` and `TRUNCATE`, so the log is append-only even to the application itself. And `StripeRefund.idempotencyKey` is unique, so a single financial action can only be recorded once.

## Project layout

```
prisma/        schema, migrations, seed
scripts/       smoke.ts (HTTP smoke test), inspect.ts
src/
  app/         (public)/returns, dashboard/*, login, api/**
  components/  ui, shared, portal, dashboard, cases, policies
  lib/
    agent/           graph, tools, prompts, schemas, narrator
    policy-engine/   rules and evaluation
    refund-engine/   money math and risk
    integrations/    shopify, stripe, email, slack (mock and live behind one interface)
    cases/           service, executor (the only code that moves money), queries
    auth/ audit/ security/ db/
  proxy.ts     auth guard for /dashboard
tests/         unit, integration, e2e
docs/          architecture, agent workflow, security, demo script, presentation, postman
```

The stack: Next.js 16 with the App Router, React 19, TypeScript, Tailwind v4, Radix primitives, Recharts, TanStack Query, Prisma 7 on PostgreSQL, LangGraph with the Postgres checkpointer, Vitest and Playwright. The UI components are written by hand on Radix in the shadcn style, not generated with the shadcn CLI.

## API

Pages: `/returns`, `/returns/track/[caseId]`, `/login`, `/dashboard`, `/dashboard/cases`, `/dashboard/cases/[id]`, `/dashboard/policies`, `/dashboard/analytics`, `/dashboard/audit-logs`, `/dashboard/settings/integrations`, `/dashboard/settings/team`.

Public and rate limited: `POST /api/returns/lookup-order`, `POST /api/returns/cases`, `GET /api/returns/cases/:token`, `POST /api/returns/cases/:token/message`, `POST /api/uploads/evidence`, `GET /api/health`.

<details>
<summary>Staff endpoints</summary>

| Endpoint                                                                    | Who                               |
| --------------------------------------------------------------------------- | --------------------------------- |
| `GET /api/cases`, `GET /api/cases/export` (CSV)                             | anyone signed in with case access |
| `GET`, `PATCH /api/cases/:id`                                               | view, note                        |
| `POST /api/cases/:id/analyze`                                               | support and above                 |
| `POST /api/cases/:id/request-info`, `/escalate`, `/notes`, `/assign`        | support and above                 |
| `POST /api/cases/:id/approve`, `/partial-approve`                           | manager, admin (by amount tier)   |
| `POST /api/cases/:id/reject`, `/retry-processing`                           | manager, admin                    |
| `GET /api/cases/:id/workflow-trace`                                         | anyone with case access           |
| `GET /api/dashboard/metrics`, `GET /api/analytics`                          | view                              |
| `GET`, `POST /api/policies`, `PATCH /api/policies/:id`                      | manage                            |
| `POST /api/policies/:id/publish`                                            | admin                             |
| `GET /api/audit-logs`                                                       | view                              |
| `GET /api/integrations`, `POST /api/integrations/{shopify,stripe,llm}/test` | admin                             |
| `GET`, `POST /api/users`, `PATCH /api/users/:id`                            | team manage                       |
| `POST /api/webhooks/shopify`, `POST /api/webhooks/stripe`                   | signature checked                 |

</details>

Every error has the same shape, `{ "error": { "code", "message", "correlationId" } }`, and every response carries an `x-correlation-id` header so you can trace a request through the audit log. A Postman collection is in [`docs/postman/`](docs/postman/RefundOps.postman_collection.json).

## Going to production

Three things to do first:

1. **Replace the demo login.** It is controlled by `DEMO_AUTH_ENABLED`. Set that to `false` and swap `getSessionUser` in `src/lib/auth/session.ts` for Auth.js, OIDC or SAML, mapping your provider's groups onto the four roles. Every route reads the user only through that function, so nothing else changes.
2. **Move uploads off local disk.** Evidence files are written to `UPLOAD_DIR`. With more than one instance, use S3-compatible storage.
3. **Keep `STRIPE_REFUNDS_ENABLED=false`** until you have run a complete sandbox cycle.

Where it can run: Vercel with Neon, Supabase or RDS for the database; Railway or Render from the Dockerfile with a managed Postgres, running `prisma migrate deploy` as a pre-deploy step; or AWS with ECS Fargate or App Runner, RDS, S3 and Secrets Manager behind a TLS 1.2+ load balancer.

## Known gaps

I would rather list these than have you find them:

- The live Shopify and Stripe paths have not been exercised against real accounts.
- The Docker image and compose stack have not been built.
- Authentication is the demo login. Production OIDC is documented but not wired up.
- The virus scan on uploads is an interface with a no-op implementation.
- Rate limiting is in memory, per instance. A cluster needs Redis.
- Customer data anonymization is documented and has a database column, but the admin action is a stub.
- Multi-currency works at the data level. Exchange rates and tax jurisdictions are not modelled.
- Analytics read straight from the transactional tables, which is fine for a demo and not for scale.

Things I would build next: SSO with MFA, S3 evidence storage with ClamAV, a queue for webhooks, Slack approvals you can action in the message, store-credit and exchange execution, and a "what would this policy have decided last month" simulator.

## More documentation

- [`docs/architecture.md`](docs/architecture.md) for system design
- [`docs/agent-workflow.md`](docs/agent-workflow.md) for the graph nodes and interrupt
- [`docs/security.md`](docs/security.md) for the threat model, retention and anonymization
- [`docs/demo-script.md`](docs/demo-script.md) for a three-minute demo and a five-minute technical walkthrough
- [`docs/presentation.md`](docs/presentation.md) for the slide deck and screenshot list
- [`docs/e2e-test-plan.md`](docs/e2e-test-plan.md) for the end-to-end scenarios

## Data retention

Keep case and audit records for the statutory period, commonly six to seven years for financial records. Delete or anonymize evidence images twelve months after a case closes. On a verified erasure request, anonymize the customer's personal data but keep the financial record (amounts and Stripe ids) that the law requires.
