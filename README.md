<div align="center">

# 🤖 Autonomous Returns & Refunds Agent

### RefundOps AI — an AI agent that investigates returns, a human that approves the money.

**LangGraph agent · Human-in-the-loop approvals · Deterministic refund math · Stripe & Shopify · Append-only audit trail**

<br />

![Next.js](https://img.shields.io/badge/Next.js_16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind_v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma_7-2D3748?style=for-the-badge&logo=prisma&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-1C3C3C?style=for-the-badge&logo=langchain&logoColor=white)
![Stripe](https://img.shields.io/badge/Stripe-635BFF?style=for-the-badge&logo=stripe&logoColor=white)
![Shopify](https://img.shields.io/badge/Shopify-7AB55C?style=for-the-badge&logo=shopify&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)

![Tests](https://img.shields.io/badge/tests-117_unit%2Fintegration_%2B_8_e2e_passing-brightgreen?style=flat-square)
![Typecheck](https://img.shields.io/badge/typecheck-passing-brightgreen?style=flat-square)
![Lint](https://img.shields.io/badge/eslint-passing-brightgreen?style=flat-square)
![Security](https://img.shields.io/badge/no_refund_without_a_human-enforced-red?style=flat-square)
![Node](https://img.shields.io/badge/node-%3E%3D22.12-339933?style=flat-square&logo=nodedotjs&logoColor=white)

<br />

[**Quick start**](#-quick-start) · [**Architecture**](#-architecture) · [**Agent workflow**](#-agent-workflow) · [**Safety design**](#-human-in-the-loop-safety) · [**API**](#-routes--api) · [**Docs**](#-documentation)

</div>

---

> [!IMPORTANT]
> **Core principle:** the AI can investigate, recommend, draft communication and start an approval workflow — **it can never move money.** Every Stripe refund requires an explicit, audited approval from an authorized human.

## ✨ Why this project

Manual returns operations are slow, inconsistent and hard to audit. This platform lets an AI agent do the investigative legwork (order lookup, policy matching, eligibility, risk, calculation, customer draft) while keeping **humans in control of every financial decision** and recording everything in a tamper-resistant audit log.

| 🧠 Agentic, not a prompt                                                                             | 💰 Money by code, not LLM                                                                                                  | 🛡️ Safe by construction                                                                              |
| :--------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| A 10-node **LangGraph** `RefundResolutionGraph` with typed tools and a durable approval `interrupt`. | A deterministic **policy engine**, **refund calculator** (integer minor units) and **risk scorer**. The LLM only explains. | Idempotent Stripe refunds, RBAC on every endpoint, append-only audit log, prompt-injection defenses. |

## 🧩 Features

<table>
<tr>
<td width="50%" valign="top">

### 🛍️ Customer portal — `/returns`

- Order lookup verified by order number + email (generic errors, no order enumeration)
- Item selector, 6 request types, 9 reasons, preferred resolution
- JPG / PNG / WEBP / PDF evidence upload
- Privacy consent + secure, unguessable tracking page (192-bit token)
- Customer-safe status labels only — **never** AI reasoning, risk or internal notes

</td>
<td width="50%" valign="top">

### 🧑‍💼 Operations dashboard — `/dashboard`

- KPIs, charts, attention list, activity feed
- Case queue: search, 9 filters, sort, pagination, bulk assign, CSV export
- Case detail: AI analysis card, refund breakdown, policy clauses, risk indicators, reply draft, **workflow trace drawer**
- Approve · modify · partial · reject · request info · escalate · assign · note · re-run AI
- Policy manager (Draft / Published / Archived), analytics, audit logs, integrations, team & roles

</td>
</tr>
<tr>
<td valign="top">

### 🤖 Agent & engines

- `RefundResolutionGraph` with a Postgres checkpointer
- 16 configurable policy rules
- Strict Zod-validated structured output
- The model may only make a decision **more** conservative

</td>
<td valign="top">

### 🔌 Integrations

- **Shopify** — mock + live Admin API
- **Stripe** — mock, test sandbox, live
- **Email** — Resend or mock mailer
- **Slack** — optional notifications
- **LLM** — any OpenAI-compatible endpoint, or a deterministic offline rules model

</td>
</tr>
</table>

## 🚀 Quick start

> [!TIP]
> Runs **fully mocked** — no Shopify, Stripe or OpenAI account needed. A "Demo mode" banner shows while integrations are mocked.

**Prerequisites:** Node.js ≥ 22.12 and PostgreSQL 15+ (or Docker, see [Docker](#-docker)).

```bash
git clone https://github.com/Nikhil272k5/Autonomous-Returns-Refunds-Agent.git
cd Autonomous-Returns-Refunds-Agent
npm install
cp .env.example .env              # Windows: copy .env.example .env
# edit .env → set DATABASE_URL, then generate secrets:
#   openssl rand -base64 48   → AUTH_SECRET
#   openssl rand -hex 32      → ENCRYPTION_KEY
npm run db:generate               # generate the Prisma client
npm run db:deploy                 # apply migrations (incl. audit append-only trigger)
npm run db:seed                   # demo data
npm run dev                       # http://127.0.0.1:3000
```

| Open               | URL                                                                                  |
| :----------------- | :----------------------------------------------------------------------------------- |
| 🛍️ Customer portal | <http://127.0.0.1:3000/returns> — try order `1019` with `abigail.hughes@example.com` |
| 🧑‍💼 Dashboard       | <http://127.0.0.1:3000/dashboard> (log in with a [demo user](#-demo-credentials))    |
| ❤️ Health          | <http://127.0.0.1:3000/api/health>                                                   |

Production build: `npm run build && npm start` (binds to `127.0.0.1`).

<details>
<summary><b>🪟 Windows tip — project path contains <code>&</code></b></summary>

If the folder name contains `&`, the `npm`/`npx` shims break. Run tools through Node directly, e.g. `node node_modules/next/dist/bin/next dev -H 127.0.0.1` or `node node_modules/vitest/vitest.mjs run`. Cloning into a path without `&` (as above) avoids it.

</details>

## 🔑 Demo credentials

Password for every user: `DemoPassword123!` — **local demo only.**

| Email                     | Role            | Can approve refunds                              |
| :------------------------ | :-------------- | :----------------------------------------------- |
| `admin@refundops.local`   | `ADMIN`         | ✅ Any amount                                    |
| `manager@refundops.local` | `MANAGER`       | ✅ Up to the admin threshold ($1,000 by default) |
| `agent@refundops.local`   | `SUPPORT_AGENT` | ❌ Review, note, escalate only                   |
| `viewer@refundops.local`  | `VIEWER`        | ❌ Read-only                                     |

## 🏗️ Architecture

```mermaid
flowchart LR
  C[Customer] -->|/returns| PORTAL[Next.js public portal]
  OPS[Support / Manager / Admin] -->|/dashboard| DASH[Next.js dashboard]
  PORTAL & DASH --> API[Route Handlers<br/>auth + RBAC + Zod + rate limit + correlation id]
  API --> SVC[Case service]
  SVC --> GRAPH[LangGraph<br/>RefundResolutionGraph]
  GRAPH --> TOOLS[Allow-listed typed tools]
  TOOLS --> SHOP[(Shopify adapter<br/>mock / live)]
  TOOLS --> POL[Policy engine]
  TOOLS --> CALC[Refund calculator]
  TOOLS --> RISK[Risk scorer]
  GRAPH --> LLM[LLM narrator<br/>OpenAI-compatible / rules]
  GRAPH <-->|checkpoints| PG[(PostgreSQL)]
  SVC --> PG
  SVC --> EXEC[Refund executor]
  EXEC --> STRIPE[(Stripe adapter<br/>mock / test / live)]
  EXEC --> SHOP
  EXEC --> MAIL[Email / Slack]
  API --> AUDIT[(Append-only AuditLog)]
  STRIPE -. webhooks .-> API
  SHOP -. webhooks .-> API
```

## 🔄 Agent workflow

```mermaid
flowchart TD
  A[intake_validation] -->|missing data| F
  A --> B[fetch_order_data]
  B --> P[fetch_policy]
  P -->|blocked / no policy| F
  P --> D[determine_eligibility]
  D --> E[calculate_refund<br/>deterministic]
  E --> R[evaluate_risk]
  R --> F[generate_recommendation<br/>strict JSON schema]
  F --> H{{human_approval<br/>INTERRUPT: PENDING_HUMAN_APPROVAL}}
  H -->|reject / request info| Z[finalize]
  H -->|authorized human approved| X[execute_approved_action<br/>revalidate, idempotent Stripe refund]
  X -->|ok| Z
  X -->|Stripe/Shopify error| EX[handle_exception<br/>PROCESSING_FAILED, no blind retry]
```

## 🛡️ Human-in-the-loop safety

1. The graph pauses at `human_approval` with `interrupt()`; state is checkpointed in PostgreSQL and the case becomes `PENDING_HUMAN_APPROVAL`.
2. `requiresHumanApproval` is forced to `true` in the schema — the model cannot turn it off.
3. Approval needs an authorized role, a confirmation checkbox, plus a risk acknowledgement and note for HIGH/CRITICAL cases (and for any override or amount change).
4. The amount is capped by the deterministic maximum refundable and **revalidated against live payment data** right before Stripe is called.
5. On a Stripe/Shopify failure the case goes to `PROCESSING_FAILED` — no blind retry. A manager can retry safely; the idempotency key prevents duplicates.
6. Re-running the assessment supersedes the paused run, so only the latest recommendation can be actioned.

## 🧰 Tech stack

| Layer            | Choice                                                                                                                                                      |
| :--------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Frontend**     | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Radix UI (shadcn-style components), Lucide, Recharts, React Hook Form + Zod, TanStack Query |
| **Backend**      | Next.js Route Handlers, Zod on every request, standardized errors, correlation IDs                                                                          |
| **Database**     | PostgreSQL, Prisma 7 (adapter-pg), migrations + append-only audit trigger                                                                                   |
| **Agent**        | LangGraph (JS) with the Postgres checkpointer, LangChain OpenAI-compatible chat model                                                                       |
| **Integrations** | Shopify Admin API, Stripe, Resend, Slack webhook                                                                                                            |
| **Auth**         | Signed JWT session cookie (HS256, `jose`), bcrypt demo users, RBAC — swap to Auth.js/OIDC for production                                                    |
| **Quality**      | Vitest (unit + integration), Playwright (e2e), ESLint, Prettier, GitHub Actions, Docker                                                                     |

> The UI components are shadcn-style, hand-written on Radix primitives in `src/components/ui` rather than generated with the shadcn CLI.

## 📁 Folder structure

```text
prisma/               schema.prisma, migrations/, seed.ts
scripts/              smoke.ts (HTTP smoke test), inspect.ts
src/
  app/
    (public)/returns/ customer portal + tracking
    dashboard/        overview, cases, policies, analytics, audit-logs, settings/*
    login/  api/**    route handlers
  components/         ui/, shared/, portal/, dashboard/, cases/, policies/
  lib/
    agent/            graph, tools, prompts, schemas, narrator, recommend
    policy-engine/    rules + deterministic evaluation
    refund-engine/    calculate (money math), risk
    integrations/     shopify|stripe|email|slack  (mock + live behind one interface)
    cases/            service (orchestration), executor (the ONLY code that moves money), queries
    auth/ audit/ security/ db/
  proxy.ts            Next 16 auth guard for /dashboard
tests/                unit/, integration/, e2e/
docs/                 architecture, agent-workflow, security, demo-script, presentation, e2e plan, postman/
```

## ⚙️ Environment variables

See [`.env.example`](.env.example). Secrets are read server-side only and never sent to the browser.

<details>
<summary><b>Show all variables</b></summary>

| Variable                                                                                              | Purpose                                                             | Default                            |
| :---------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------ | :--------------------------------- |
| `DATABASE_URL`                                                                                        | PostgreSQL connection string                                        | required                           |
| `AUTH_SECRET`                                                                                         | Session JWT signing secret (32+ chars)                              | required                           |
| `ENCRYPTION_KEY`                                                                                      | 64 hex chars, AES-256-GCM for secrets at rest                       | required                           |
| `APP_URL`                                                                                             | Public base URL (`https://` enables `Secure` cookies)               | `http://127.0.0.1:3000`            |
| `DEMO_AUTH_ENABLED`                                                                                   | Enable the seeded password login                                    | `true` (set `false` in production) |
| `SHOPIFY_MODE`                                                                                        | `mock` or `live`                                                    | `mock`                             |
| `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_ADMIN_ACCESS_TOKEN`, `SHOPIFY_API_VERSION`, `SHOPIFY_WEBHOOK_SECRET` | Live Shopify                                                        | empty                              |
| `STRIPE_MODE`                                                                                         | `mock`, `test` or `live`                                            | `mock`                             |
| `STRIPE_REFUNDS_ENABLED`                                                                              | Must be `true` before the **real** Stripe API is called for refunds | `false`                            |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                                                          | Sandbox / live Stripe                                               | empty                              |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL`                                                   | LLM (empty key → deterministic rules model)                         | empty                              |
| `RESEND_API_KEY`, `EMAIL_FROM`                                                                        | Email (empty key → mock mailer)                                     | empty                              |
| `SLACK_WEBHOOK_URL`                                                                                   | Optional approval notifications                                     | empty                              |
| `APPROVAL_NOTE_REQUIRED`                                                                              | Org setting: a note is mandatory on every approval                  | `false`                            |
| `UPLOAD_DIR`, `UPLOAD_MAX_BYTES`                                                                      | Evidence storage and size cap                                       | `./uploads`, 5 MiB                 |
| `AGENT_CHECKPOINTER`                                                                                  | `postgres` (durable) or `memory` (tests)                            | `postgres`                         |
| `POSTGRES_PASSWORD`                                                                                   | docker-compose only                                                 |                                    |

</details>

## 🗄️ Database, migrations and seed

```bash
npm run db:deploy      # apply migrations (production / CI)
npm run db:migrate     # create a new migration in development
npm run db:seed        # seed demo data (refuses to run if users already exist)
npm run db:reset       # DROP + recreate + migrate (DEV ONLY; then run db:seed)
```

- `AuditLog` has a trigger that rejects `UPDATE`, `DELETE` and `TRUNCATE` — append-only even for the application.
- `StripeRefund.idempotencyKey` is unique, so one financial action can only be recorded once.

The seed creates **20 customers, 30 orders, 40 line items, ~20 refund cases across every status, AI assessments, 3 policy versions, users in all four roles, customer messages, notes and ~130+ audit rows.**

<details>
<summary><b>Seeded scenarios</b></summary>

| Order | Scenario                                                       |
| :---- | :------------------------------------------------------------- |
| 1001  | Eligible return, return required first                         |
| 1002  | Outside the return window (rejected)                           |
| 1003  | Damaged item with evidence (refunded)                          |
| 1004  | Final-sale item, with prompt-injection text in the description |
| 1005  | Partial refund (restocking fee)                                |
| 1006  | Duplicate / already-refunded order                             |
| 1007  | High-value order, escalation to an admin                       |
| 1008  | Customer with repeated refund history (HIGH risk)              |
| 1009  | Missing item (refunded)                                        |
| 1010  | Wrong item received                                            |
| 1011  | More information needed                                        |
| 1012  | Stripe processing failure (`PROCESSING_FAILED`)                |
| 1013  | Item already refunded                                          |
| 1014  | Return required before refund                                  |
| 1023  | Approved but not yet processed                                 |

</details>

## 🧪 Tests

```bash
npm run test:unit          # 98 tests: calculator, policy engine, risk, RBAC, security, Zod, agent schema
npm run test:integration   # 19 tests against a real PostgreSQL (TEST_DATABASE_URL)
npm test                   # both (117)
npm run build && npm run test:e2e   # 8 Playwright tests (npx playwright install chromium)
npm run lint && npm run typecheck && npm run format:check
```

- Integration tests reset a database whose name **must contain `_test`**. Default: `postgresql://postgres@127.0.0.1:5433/refundops_test`. Override with `TEST_DATABASE_URL`.
- E2E tests reset **the database in `DATABASE_URL`** and seed it, then start `next start` on port 3100 — use a throwaway database. `E2E_SKIP_SEED=1` skips the reset.
- `scripts/smoke.ts` is a quick HTTP check against a running server: `SMOKE_URL=http://127.0.0.1:3000 npx tsx scripts/smoke.ts` (16 checks).
- Full plan: [`docs/e2e-test-plan.md`](docs/e2e-test-plan.md).

## 🐳 Docker

```bash
cp .env.example .env     # set POSTGRES_PASSWORD, AUTH_SECRET, ENCRYPTION_KEY
podman login registry.redhat.io        # images come from Red Hat's registry
docker compose up --build              # db + migrate job + app on http://127.0.0.1:3000
docker compose --profile seed run --rm seed   # optional demo data
```

Images: `ubi9/nodejs-22-minimal` and `rhel9/postgresql-16`. Containers run as non-root with all capabilities dropped, a read-only root filesystem for the app, and ports published to `127.0.0.1` only. The Dockerfile and compose file were not built in the authoring environment — treat the first build as a smoke test.

## 🔌 Connect real services

<details>
<summary><b>🛍️ Shopify</b></summary>

1. Shopify admin → **Settings → Apps and sales channels → Develop apps** → create a custom app.
2. Grant Admin API scopes: `read_orders`, `write_orders`, `read_customers`, `read_products`, `read_fulfillments`.
3. Install the app and copy the **Admin API access token**.
4. In `.env`:
   ```bash
   SHOPIFY_MODE=live
   SHOPIFY_STORE_DOMAIN=your-store.myshopify.com
   SHOPIFY_ADMIN_ACCESS_TOKEN=shpat_...
   SHOPIFY_WEBHOOK_SECRET=<app API secret>
   ```
5. Register webhooks to `https://<your-host>/api/webhooks/shopify` for `orders/updated`, `fulfillments/create`, `fulfillments/update`, `refunds/create`, `customers/update`. Each request is verified by HMAC-SHA256 on the raw body.
6. **Dashboard → Integrations → Test connection**.

Orders are matched to Stripe by payment-intent reference. For live orders, add the Stripe payment-intent id as a note attribute named `stripe_payment_intent_id` (see `src/lib/integrations/shopify/live.ts`).

</details>

<details>
<summary><b>💳 Stripe sandbox &amp; webhooks</b></summary>

1. Use a Stripe account in **test mode** and copy the `sk_test_...` key.
2. Set `STRIPE_MODE=test`, `STRIPE_SECRET_KEY=sk_test_...`, `STRIPE_REFUNDS_ENABLED=true`. Without the last flag, the real Stripe API is never called.
3. Local webhooks:
   ```bash
   stripe listen --forward-to 127.0.0.1:3000/api/webhooks/stripe
   # copy the whsec_... into STRIPE_WEBHOOK_SECRET
   stripe trigger charge.refund.updated
   ```
4. Test cards: `4242 4242 4242 4242` (success), `4000 0000 0000 0077` (funds available immediately), `4000 0000 0000 0341` (attaches then fails charges), `4000 0000 0000 9995` (insufficient funds). Any future expiry, any CVC.
5. Create a test PaymentIntent for the order and store its id on the order (the seed uses `pi_demo_<order>`; in mock mode a payment intent containing `_fail` simulates a refund failure).

</details>

<details>
<summary><b>🧠 LLM provider</b></summary>

Without keys, a deterministic local "rules" narrator writes the explanation and draft, so the whole demo works offline. To use a model:

```bash
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini
# optional, any OpenAI-compatible endpoint (Azure OpenAI, vLLM, Ollama, a gateway):
OPENAI_BASE_URL=https://.../v1
```

Model output is validated against a strict Zod schema; on failure or timeout the system falls back to the rules narrator. Customer free text is wrapped in a delimited untrusted block, and instructions inside it are ignored.

</details>

## 🌐 Routes & API

**Pages:** `/returns` · `/returns/track/[caseId]` · `/login` · `/dashboard` · `/dashboard/cases` · `/dashboard/cases/[id]` · `/dashboard/policies` · `/dashboard/analytics` · `/dashboard/audit-logs` · `/dashboard/settings/integrations` · `/dashboard/settings/team`

**Public (rate limited):** `POST /api/returns/lookup-order` · `POST /api/returns/cases` · `GET /api/returns/cases/:token` · `POST /api/returns/cases/:token/message` · `POST /api/uploads/evidence` · `GET /api/health`

<details>
<summary><b>Admin endpoints (session + RBAC + Zod)</b></summary>

| Method and path                                                                                                    | Permission                    |
| :----------------------------------------------------------------------------------------------------------------- | :---------------------------- |
| `GET /api/cases`, `GET /api/cases/export` (CSV)                                                                    | `case:view`                   |
| `GET` / `PATCH /api/cases/:id`                                                                                     | view / note                   |
| `POST /api/cases/:id/analyze`                                                                                      | `case:analyze`                |
| `POST /api/cases/:id/request-info`, `/escalate`, `/notes`, `/assign`                                               | support and above             |
| `POST /api/cases/:id/approve`, `/partial-approve`                                                                  | MANAGER, ADMIN (amount tiers) |
| `POST /api/cases/:id/reject`, `/retry-processing`                                                                  | MANAGER, ADMIN                |
| `GET /api/cases/:id/workflow-trace`                                                                                | `case:view`                   |
| `GET /api/dashboard/metrics`, `GET /api/analytics`                                                                 | view                          |
| `GET` / `POST /api/policies`, `PATCH /api/policies/:id`, `POST /api/policies/:id/publish`                          | manage / publish (ADMIN)      |
| `GET /api/audit-logs`                                                                                              | view                          |
| `GET /api/integrations`, `POST /api/integrations/{shopify,stripe,llm}/test`, `POST /api/integrations/shopify/sync` | ADMIN                         |
| `GET` / `POST /api/users`, `PATCH /api/users/:id`                                                                  | `team:manage`                 |
| `POST /api/webhooks/shopify`, `POST /api/webhooks/stripe`                                                          | HMAC / signature              |
| `GET /api/evidence/:key`                                                                                           | signed URL                    |

</details>

Errors use one shape: `{ "error": { "code", "message", "correlationId" } }`, and every response carries `x-correlation-id`. A Postman collection is in [`docs/postman/`](docs/postman/RefundOps.postman_collection.json).

## 🔐 Security

Full model in [`docs/security.md`](docs/security.md). Highlights:

- **No money without a human** — only `executeApprovedRefund` calls Stripe, and it requires a confirmed `Approval` row by an authorized user. The AI has no tool that can reach it.
- **RBAC on every endpoint**, server-side. Approval tiers: manager above $250, admin above $1,000 (configurable per policy).
- **Idempotency** — atomic status claim, unique idempotency key, payment re-validation before each refund. Concurrent approvals produce exactly one refund (covered by an integration test).
- **Append-only, redacted audit trail** — actor, previous/new values, correlation id, success/failure.
- Stripe & Shopify HMAC webhook verification, rate limiting, Zod everywhere, upload allow-list + size cap + magic-byte check + virus-scan interface, signed evidence URLs, security headers, no secrets or PII in logs.
- **Prompt-injection defense** — customer text is untrusted and delimited, tools are allow-listed and typed, the LLM cannot widen a decision, and money is never computed by the LLM.
- Secrets in environment variables (AES-256-GCM if stored); payment references masked in the UI.
- **Privacy** — consent notice in the portal; retention guidance and an anonymization workflow in `docs/security.md` (the `anonymizedAt` column exists; the admin action is a documented stub).

<details>
<summary><b>Switching to production authentication</b></summary>

The demo login (`/api/auth/login`, bcrypt users) is controlled by `DEMO_AUTH_ENABLED`. For production, set it to `false` and replace `getSessionUser` in `src/lib/auth/session.ts` with Auth.js/OIDC or SAML, mapping the provider's group claims to the four roles. Every route reads the user only through `getSessionUser`, so no other code changes.

</details>

## 🚢 Deployment

- **Vercel** (app) + **Neon / Supabase / RDS** (Postgres): set env vars, run `npm run db:deploy` in build/release, use `AGENT_CHECKPOINTER=postgres`. Replace local-disk uploads with object storage (ephemeral FS).
- **Railway / Render**: deploy the Dockerfile (`runtime` target), attach managed Postgres, run `node node_modules/prisma/build/index.js migrate deploy` as a pre-deploy command (the `tools` target has the Prisma CLI). Add a persistent disk or S3 for uploads.
- **AWS**: ECS Fargate / App Runner, RDS PostgreSQL, S3 for evidence, Secrets Manager, ALB with TLS 1.2+.
- Always: `DEMO_AUTH_ENABLED=false` with OIDC wired, `https://` in `APP_URL`, and `STRIPE_REFUNDS_ENABLED=false` until a full sandbox run is complete.

## 📚 Documentation

| Doc                                                               | What's inside                             |
| :---------------------------------------------------------------- | :---------------------------------------- |
| [`docs/architecture.md`](docs/architecture.md)                    | System design and data model              |
| [`docs/agent-workflow.md`](docs/agent-workflow.md)                | LangGraph nodes, state, interrupts        |
| [`docs/security.md`](docs/security.md)                            | Threat model, retention, anonymization    |
| [`docs/e2e-test-plan.md`](docs/e2e-test-plan.md)                  | End-to-end scenarios                      |
| [`docs/demo-script.md`](docs/demo-script.md)                      | 3-minute demo + 5-minute technical script |
| [`docs/presentation.md`](docs/presentation.md)                    | 15-slide deck + screenshot list           |
| [`docs/postman/`](docs/postman/RefundOps.postman_collection.json) | Postman collection                        |

## ⚠️ Known limitations

- Live Shopify and live/sandbox Stripe paths follow the official API contracts but were **not exercised against real accounts**; mock providers cover the tested paths.
- The Docker image and compose stack were not built in the authoring environment.
- Auth is a demo credential login; production OIDC is documented but not wired.
- Evidence is stored on local disk (use S3-compatible storage for multiple instances); the virus scan is a no-op interface.
- Rate limiting is in-memory per instance (use Redis for a cluster).
- Customer anonymization is documented but only stubbed as a column.
- Multi-currency is supported at the data level; FX and tax-jurisdiction rules are not modeled.
- Analytics query OLTP tables directly; a warehouse would be needed at scale.

## 🗺️ Roadmap

- [ ] Auth.js with SSO + MFA
- [ ] S3 evidence storage + ClamAV scanning
- [ ] Redis rate limiting and BullMQ queues for webhooks/workflows
- [ ] Slack interactive approvals
- [ ] Store-credit and exchange execution, return-label generation
- [ ] Policy A/B simulation ("what would this policy have decided last month?")
- [ ] LLM evaluation harness for human-agreement tracking
- [ ] i18n and OpenTelemetry tracing

## 🗃️ Data retention

Keep case and audit records for the statutory period (commonly 6–7 years for financial records). Delete or anonymize evidence images 12 months after a case closes, and anonymize customer PII on a verified erasure request while retaining the financial record (amounts, Stripe ids) required by law.

---

<div align="center">

**Built to show how AI agents and human oversight can work together on money-moving workflows.**

⭐ If this project helps you, consider starring the repo.

</div>
