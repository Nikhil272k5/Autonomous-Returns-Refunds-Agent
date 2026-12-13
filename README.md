# Autonomous Returns & Refunds Agent (RefundOps AI / ReturnFlow AI)

An AI-assisted returns and refunds operations platform. Customers submit return requests. A **LangGraph** agent investigates them with Shopify data and the active policy, then recommends a decision. **A human must approve before any Stripe refund is created.**

> The AI can investigate, recommend, draft communication and start an approval workflow. It can never move money.

- [1. Features](#1-features)
- [2. Architecture](#2-architecture)
- [3. Workflow](#3-workflow)
- [4. Tech stack](#4-tech-stack)
- [5. Folder structure](#5-folder-structure)
- [6. Quick start (fully mocked demo)](#6-quick-start-fully-mocked-demo)
- [7. Environment variables](#7-environment-variables)
- [8. Database, migrations and seed](#8-database-migrations-and-seed)
- [9. Tests](#9-tests)
- [10. Docker](#10-docker)
- [11. Connect real Shopify](#11-connect-real-shopify)
- [12. Stripe sandbox and webhooks](#12-stripe-sandbox-and-webhooks)
- [13. LLM setup](#13-llm-setup)
- [14. Demo credentials](#14-demo-credentials)
- [15. Routes and API](#15-routes-and-api)
- [16. Security](#16-security-considerations)
- [17. Human-in-the-loop safety design](#17-human-in-the-loop-safety-design)
- [18. Known limitations](#18-known-limitations)
- [19. Future enhancements](#19-future-enhancements)
- [20. Deployment](#20-deployment)

More detail is in [`docs/architecture.md`](docs/architecture.md), [`docs/agent-workflow.md`](docs/agent-workflow.md), [`docs/security.md`](docs/security.md), [`docs/e2e-test-plan.md`](docs/e2e-test-plan.md), [`docs/demo-script.md`](docs/demo-script.md) and [`docs/presentation.md`](docs/presentation.md).

## 1. Features

**Customer portal** (`/returns`)

- Order lookup verified by order number plus e-mail. A wrong e-mail returns the same generic message, so orders can't be enumerated.
- Item selector with quantity and condition, six request types, nine reasons, preferred resolution, and JPG/PNG/WEBP/PDF evidence upload.
- Privacy consent and a secure tracking page (`/returns/track/[caseId]`). The token is 192-bit and unguessable. The page shows customer-safe status labels only, never AI reasoning, risk or internal notes.

**Operations dashboard** (`/dashboard`)

- KPIs, charts, an attention list and an activity feed.
- Case queue with search, 9 filters, sorting, pagination, bulk assignment and CSV export.
- Case detail with the AI analysis card, deterministic refund breakdown, policy clauses, risk indicators, a customer reply draft, and a **workflow trace drawer**.
- Approval controls: approve, modify amount, partial approve, reject, request info, escalate, assign, note, re-run AI. Approval opens a confirmation modal with a mandatory checkbox.
- Policy manager with versions (Draft / Published / Archived), a structured form, a customer-facing text editor and a rule catalog.
- Analytics, audit logs, integrations status, and team and roles.

**Agent and engines**

- `RefundResolutionGraph` with 10 nodes and a durable human-approval `interrupt`.
- Deterministic **policy engine** (16 configurable rules), **refund calculator** (integer minor units) and **risk scorer**.
- The LLM only narrates. Money and eligibility come from code, and the model may only make a decision _more_ conservative.

**Integrations**: Shopify (mock and live), Stripe (mock, sandbox and live), Resend (or a mock mailer), Slack (optional), OpenAI-compatible LLM (or a deterministic local "rules" model).

## 2. Architecture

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

## 3. Workflow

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

## 4. Tech stack

| Layer        | Choice                                                                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend     | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Radix UI primitives (shadcn-style components), Lucide, Recharts, React Hook Form + Zod, TanStack Query    |
| Backend      | Next.js Route Handlers, Zod on every request, standardized errors, correlation IDs                                                                                        |
| Database     | PostgreSQL, Prisma 7 (adapter-pg), migrations plus an append-only audit trigger                                                                                           |
| Agent        | LangGraph (JS) with the Postgres checkpointer, LangChain OpenAI-compatible chat model                                                                                     |
| Integrations | Shopify Admin API, Stripe, Resend, Slack webhook                                                                                                                          |
| Auth         | Signed JWT session cookie (HS256, `jose`) with bcrypt demo users and RBAC. Swap to Auth.js/OIDC for production, see [section 16](#switching-to-production-authentication) |
| Quality      | Vitest (unit and integration), Playwright (e2e), ESLint, Prettier, GitHub Actions, Docker                                                                                 |

> The UI components are shadcn-style, written by hand on Radix primitives in `src/components/ui`, rather than generated with the shadcn CLI.

## 5. Folder structure

```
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
    cases/            service (workflow orchestration), executor (the only code that moves money), queries
    auth/ audit/ security/ db/
  proxy.ts            Next 16 auth guard for /dashboard
tests/                unit/, integration/, e2e/
docs/                 architecture, agent-workflow, security, demo-script, presentation, e2e plan, postman/
```

## 6. Quick start (fully mocked demo)

Prerequisites: Node.js >= 22.12, a PostgreSQL 15+ instance (or Docker and the [compose stack](#10-docker)). No Shopify, Stripe or OpenAI account is needed.

```bash
git clone <this repo> && cd "Autonomous Returns & Refunds Agent"
npm install
cp .env.example .env            # Windows: copy .env.example .env
# Edit .env: set DATABASE_URL, and generate AUTH_SECRET and ENCRYPTION_KEY:
#   openssl rand -base64 48      -> AUTH_SECRET
#   openssl rand -hex 32         -> ENCRYPTION_KEY
npm run db:generate             # generate the Prisma client
npm run db:deploy               # apply migrations
npm run db:seed                 # demo data (refuses to run if users already exist)
npm run dev                     # http://127.0.0.1:3000
```

- Customer portal: <http://127.0.0.1:3000/returns>. Try order `1019` with `abigail.hughes@example.com`.
- Dashboard: <http://127.0.0.1:3000/dashboard>. Log in with a [demo user](#14-demo-credentials).
- A "Demo mode" banner shows while Shopify, Stripe and the LLM are mocked.
- Production build: `npm run build && npm start`. The server binds to `127.0.0.1`.

> **Windows tip:** if the project path contains `&` (as it does here), the `npm` and `npx` shims break. Run the tools through Node directly, e.g. `node node_modules/next/dist/bin/next dev -H 127.0.0.1` or `node node_modules/vitest/vitest.mjs run`. Moving the project to a path without `&` fixes it.

## 7. Environment variables

See [`.env.example`](.env.example). Secrets are never sent to the browser, and integration secrets are only ever read server-side.

| Variable                                                                                              | Purpose                                                             | Default                            |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------- |
| `DATABASE_URL`                                                                                        | PostgreSQL connection string                                        | required                           |
| `AUTH_SECRET`                                                                                         | Session JWT signing secret (32+ chars)                              | required                           |
| `ENCRYPTION_KEY`                                                                                      | 64 hex chars, AES-256-GCM for secrets at rest                       | required                           |
| `APP_URL`                                                                                             | Public base URL (an `https://` URL turns on `Secure` cookies)       | `http://127.0.0.1:3000`            |
| `DEMO_AUTH_ENABLED`                                                                                   | Enable the seeded password login                                    | `true` (set `false` in production) |
| `SHOPIFY_MODE`                                                                                        | `mock` or `live`                                                    | `mock`                             |
| `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_ADMIN_ACCESS_TOKEN`, `SHOPIFY_API_VERSION`, `SHOPIFY_WEBHOOK_SECRET` | Live Shopify                                                        | empty                              |
| `STRIPE_MODE`                                                                                         | `mock`, `test` or `live`                                            | `mock`                             |
| `STRIPE_REFUNDS_ENABLED`                                                                              | Must be `true` before the **real** Stripe API is called for refunds | `false`                            |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                                                          | Live/sandbox Stripe                                                 | empty                              |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL`                                                   | LLM (empty key means the deterministic rules model)                 | empty                              |
| `RESEND_API_KEY`, `EMAIL_FROM`                                                                        | E-mail (empty key means the mock mailer)                            | empty                              |
| `SLACK_WEBHOOK_URL`                                                                                   | Optional approval notifications                                     | empty                              |
| `APPROVAL_NOTE_REQUIRED`                                                                              | Org setting: a note is mandatory on every approval                  | `false`                            |
| `UPLOAD_DIR`, `UPLOAD_MAX_BYTES`                                                                      | Evidence storage and size cap                                       | `./uploads`, 5 MiB                 |
| `AGENT_CHECKPOINTER`                                                                                  | `postgres` (durable) or `memory` (tests)                            | `postgres`                         |
| `POSTGRES_PASSWORD`                                                                                   | docker-compose only                                                 |                                    |

## 8. Database, migrations and seed

```bash
npm run db:deploy      # apply migrations (production / CI)
npm run db:migrate     # create a new migration in development
npm run db:seed        # seed demo data
npm run db:reset       # DROP + recreate + migrate (DEV ONLY; then run db:seed)
```

Notable database features:

- `AuditLog` has a trigger that rejects `UPDATE`, `DELETE` and `TRUNCATE`, so it is append-only even for the application.
- `StripeRefund.idempotencyKey` is unique, so one financial action can only be recorded once.

The seed creates 20 customers, 30 orders, 40 line items, 20 cases (15 live cases through the real workflow, plus history), 15 AI assessments, 2 archived/published/draft policy versions (3 in total), 6 users, customer messages, notes and about 130 audit rows. The scenarios covered:

| Order | Scenario                                                       |
| ----- | -------------------------------------------------------------- |
| 1001  | Eligible return, return required first                         |
| 1002  | Outside the return window (rejected)                           |
| 1003  | Damaged item with evidence (refunded)                          |
| 1004  | Final-sale item, with prompt-injection text in the description |
| 1005  | Partial refund (restocking fee)                                |
| 1006  | Duplicate/already-refunded order                               |
| 1007  | High-value order, escalation to an admin                       |
| 1008  | Customer with repeated refund history (HIGH risk)              |
| 1009  | Missing item (refunded)                                        |
| 1010  | Wrong item received                                            |
| 1011  | More information needed                                        |
| 1012  | Stripe processing failure (`PROCESSING_FAILED`)                |
| 1013  | Item already refunded                                          |
| 1014  | Return required before refund                                  |
| 1023  | Approved but not yet processed                                 |

## 9. Tests

```bash
npm run test:unit          # 98 tests: calculator, policy engine, risk, RBAC, security, Zod, agent schema
npm run test:integration   # 19 tests against a real PostgreSQL (needs TEST_DATABASE_URL, see below)
npm test                   # both
npm run build && npm run test:e2e   # Playwright (installs: npx playwright install chromium)
npm run lint && npm run typecheck && npm run format:check
```

- Integration tests reset a database whose name must contain `_test`. The default is `postgresql://postgres@127.0.0.1:5433/refundops_test`. Override it with `TEST_DATABASE_URL`.
- E2E tests reset **the database in `DATABASE_URL`** and seed it, then start `next start` on port 3100. Use a throwaway database. `E2E_SKIP_SEED=1` skips the reset.
- `scripts/smoke.ts` is a quick HTTP check against a running server: `SMOKE_URL=http://127.0.0.1:3100 npx tsx scripts/smoke.ts`.
- The full E2E plan is in [`docs/e2e-test-plan.md`](docs/e2e-test-plan.md).

## 10. Docker

```bash
cp .env.example .env     # set POSTGRES_PASSWORD, AUTH_SECRET, ENCRYPTION_KEY
podman login registry.redhat.io        # images come from Red Hat's registry
docker compose up --build              # db + migrate job + app on http://127.0.0.1:3000
docker compose --profile seed run --rm seed   # optional demo data
```

The images are `ubi9/nodejs-22-minimal` and `rhel9/postgresql-16`. Containers run as a non-root user, with all capabilities dropped, a read-only root filesystem for the app, and ports published to `127.0.0.1` only. The Dockerfile and compose file have not been built in this authoring environment, because Docker was unavailable there. Treat the first build as a smoke test.

## 11. Connect real Shopify

1. In Shopify admin, go to **Settings > Apps and sales channels > Develop apps** and create a custom app.
2. Grant Admin API scopes: `read_orders`, `write_orders`, `read_customers`, `read_products`, `read_fulfillments`.
3. Install the app and copy the **Admin API access token**.
4. In `.env`, set:
   ```
   SHOPIFY_MODE=live
   SHOPIFY_STORE_DOMAIN=your-store.myshopify.com
   SHOPIFY_ADMIN_ACCESS_TOKEN=shpat_...
   SHOPIFY_WEBHOOK_SECRET=<app API secret>
   ```
5. Register webhooks pointing to `https://<your-host>/api/webhooks/shopify` for `orders/updated`, `fulfillments/create`, `fulfillments/update`, `refunds/create` and `customers/update`. Each request is verified by HMAC-SHA256 on the raw body.
6. Use **Dashboard > Integrations > Test connection**.

Orders are matched to Stripe by payment-intent reference. For live orders, add the Stripe payment-intent id to the order as a note attribute named `stripe_payment_intent_id` (see `src/lib/integrations/shopify/live.ts`).

## 12. Stripe sandbox and webhooks

1. Use a Stripe account in **test mode**, copy the `sk_test_...` key.
2. Set `STRIPE_MODE=test`, `STRIPE_SECRET_KEY=sk_test_...` and `STRIPE_REFUNDS_ENABLED=true`. Without the last flag, the real Stripe API is never called.
3. Webhooks (local):
   ```bash
   stripe listen --forward-to 127.0.0.1:3000/api/webhooks/stripe
   # copy the whsec_... into STRIPE_WEBHOOK_SECRET
   stripe trigger charge.refund.updated
   ```
   Signatures are verified with `Stripe-Signature`.
4. Test cards: `4242 4242 4242 4242` (success), `4000 0000 0000 0077` (funds available immediately), `4000 0000 0000 0341` (attaches then fails charges), `4000 0000 0000 9995` (insufficient funds). Use any future expiry and any CVC.
5. Create a test PaymentIntent for the order and store its id on the order (the seed uses `pi_demo_<order>`; in mock mode a payment intent containing `_fail` simulates a refund failure).

## 13. LLM setup

Without keys, a deterministic local "rules" narrator writes the explanation and draft, so the whole demo works offline. To use a model:

```
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini
# optional, any OpenAI-compatible endpoint (Azure OpenAI, vLLM, Ollama, a gateway):
OPENAI_BASE_URL=https://.../v1
```

The model output is validated against a strict Zod schema. On failure or timeout the system falls back to the rules narrator. Customer free text is wrapped in a delimited untrusted block, and instructions inside it are ignored.

## 14. Demo credentials

| Email                     | Role          | Can approve refunds                                |
| ------------------------- | ------------- | -------------------------------------------------- |
| `admin@refundops.local`   | ADMIN         | Yes, any amount                                    |
| `manager@refundops.local` | MANAGER       | Yes, up to the admin threshold ($1,000 by default) |
| `agent@refundops.local`   | SUPPORT_AGENT | No                                                 |
| `viewer@refundops.local`  | VIEWER        | No (read-only)                                     |

Password for all users: `DemoPassword123!`. These are for **local demo only**.

## 15. Routes and API

**Pages**: `/returns`, `/returns/track/[caseId]`, `/login`, `/dashboard`, `/dashboard/cases`, `/dashboard/cases/[id]`, `/dashboard/policies`, `/dashboard/analytics`, `/dashboard/audit-logs`, `/dashboard/settings/integrations`, `/dashboard/settings/team`.

**Public** (rate limited): `POST /api/returns/lookup-order`, `POST /api/returns/cases`, `GET /api/returns/cases/:token`, `POST /api/returns/cases/:token/message`, `POST /api/uploads/evidence`, `GET /api/health`.

**Admin** (session plus RBAC, Zod validated):

| Method and path                                                                                                    | Permission                    |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------- |
| `GET /api/cases`, `GET /api/cases/export` (CSV)                                                                    | `case:view`                   |
| `GET PATCH /api/cases/:id`                                                                                         | view / note                   |
| `POST /api/cases/:id/analyze`                                                                                      | `case:analyze`                |
| `POST /api/cases/:id/request-info`, `/escalate`, `/notes`, `/assign`                                               | support and above             |
| `POST /api/cases/:id/approve`, `/partial-approve`                                                                  | MANAGER, ADMIN (amount tiers) |
| `POST /api/cases/:id/reject`, `/retry-processing`                                                                  | MANAGER, ADMIN                |
| `GET /api/cases/:id/workflow-trace`                                                                                | `case:view`                   |
| `GET /api/dashboard/metrics`, `GET /api/analytics`                                                                 | view                          |
| `GET POST /api/policies`, `PATCH /api/policies/:id`, `POST /api/policies/:id/publish`                              | manage / publish (ADMIN)      |
| `GET /api/audit-logs`                                                                                              | view                          |
| `GET /api/integrations`, `POST /api/integrations/{shopify,stripe,llm}/test`, `POST /api/integrations/shopify/sync` | ADMIN                         |
| `GET POST /api/users`, `PATCH /api/users/:id`                                                                      | `team:manage`                 |
| `POST /api/webhooks/shopify`, `POST /api/webhooks/stripe`                                                          | HMAC / signature              |
| `GET /api/evidence/:key`                                                                                           | signed URL                    |

Errors use one shape: `{ "error": { "code": "...", "message": "...", "correlationId": "..." } }`. Every response carries `x-correlation-id`. A Postman collection is in [`docs/postman/`](docs/postman/RefundOps.postman_collection.json).

## 16. Security considerations

See [`docs/security.md`](docs/security.md) for the full model. In brief:

- **No money without a human.** Only `executeApprovedRefund` calls Stripe, and it requires a confirmed `Approval` row made by an authorized user. The AI has no tool that can reach it.
- **RBAC on every endpoint**, enforced server-side. Approval tiers: manager above $250, admin above $1,000, both configurable in the policy.
- **Idempotency**: an atomic status claim, a unique idempotency key and a re-validation of the payment state before each refund. Concurrent approvals produce exactly one refund (covered by an integration test).
- **Audit trail**: append-only and redacted. It stores actor, previous and new values, correlation id and success or failure.
- Webhook signature checks (Stripe, Shopify HMAC), rate limiting on public endpoints, Zod everywhere, upload allow-list plus size cap plus magic-byte check plus a virus-scan interface, signed evidence URLs, security headers, and no secrets or PII in logs.
- **Prompt-injection defence**: customer text is untrusted and delimited, tools are allow-listed and typed, the LLM cannot widen a decision, and money is never computed by the LLM.
- Secrets live in environment variables and are AES-256-GCM encrypted if stored. Payment references are masked in the UI.
- **Privacy**: the customer portal carries a consent notice. Retention guidance and an anonymization workflow are in `docs/security.md`. The `anonymizedAt` column exists, and the admin action is a documented stub.

### Switching to production authentication

The demo login (`/api/auth/login`, bcrypt users) is controlled by `DEMO_AUTH_ENABLED`. For production, set it to `false` and replace `src/lib/auth/session.ts` (`getSessionUser`) with Auth.js/OIDC or SAML, mapping the identity provider's group claims to the four roles. Every route reads the user only through `getSessionUser`, so no other code changes.

## 17. Human-in-the-loop safety design

1. The graph pauses at `human_approval` with `interrupt()`. The state is checkpointed in PostgreSQL and the case becomes `PENDING_HUMAN_APPROVAL`.
2. `requiresHumanApproval` is forced to `true` in the schema. The model can't turn it off.
3. Approval needs an authorized role, a confirmation checkbox, and a risk acknowledgement plus note for HIGH/CRITICAL cases. A note is also required when overriding the AI or changing the amount.
4. The amount is capped by the deterministic maximum refundable, and revalidated against live payment data right before Stripe is called.
5. On a Stripe or Shopify failure the case goes to `PROCESSING_FAILED`. There is no blind retry. A manager can retry safely, and the idempotency key prevents a duplicate.
6. Re-running the assessment supersedes the old paused run, so only the latest recommendation can be actioned.

## 18. Known limitations

- Live Shopify and live/sandbox Stripe paths are written to the official API contracts but were **not exercised against real accounts** here. Mock providers cover the tested paths.
- The Docker image and compose stack were not built here.
- Auth is a demo credential login. Production OIDC is documented but not wired.
- Evidence files are stored on local disk (`UPLOAD_DIR`). Use S3-compatible storage for multiple instances. The virus scan is an interface with a no-op implementation.
- Rate limiting is in-memory (per instance). Use Redis for a cluster.
- Customer data anonymization is documented but only stubbed as a column.
- Multi-currency refunds are supported at the data level, but FX and tax-jurisdiction rules are not modeled.
- Analytics read directly from OLTP tables. A warehouse would be needed at scale.

## 19. Future enhancements

Auth.js with SSO and MFA, S3 evidence storage plus a ClamAV scanner, Redis rate limiting and queues (BullMQ) for webhook and workflow processing, Slack interactive approvals, store-credit and exchange execution, return-label generation (carrier APIs), fraud-network signals, policy A/B simulation ("what would this policy have decided last month?"), LLM evaluation harness for agreement tracking, i18n, and OpenTelemetry tracing.

## 20. Deployment

- **Vercel** (app) + **Neon/Supabase/RDS** (Postgres): set the env vars, run `npm run db:deploy` in the build or release step, and use `AGENT_CHECKPOINTER=postgres`. Replace local-disk uploads with object storage, since the Vercel filesystem is ephemeral.
- **Railway / Render**: deploy the Dockerfile (`runtime` target), attach a managed Postgres, set the env vars, and run `node node_modules/prisma/build/index.js migrate deploy` as a release/pre-deploy command (the `tools` target contains the Prisma CLI). Add a persistent disk or S3 for uploads.
- **AWS**: ECS Fargate or App Runner running the image, RDS PostgreSQL, S3 for evidence, Secrets Manager for credentials, ALB with TLS 1.2+ (terminate TLS in front of the container).
- In all cases: set `DEMO_AUTH_ENABLED=false` and wire OIDC, use `https://` in `APP_URL`, and keep `STRIPE_REFUNDS_ENABLED=false` until you've completed a sandbox run end to end.

## Data retention notes

Keep case and audit records for the statutory period (commonly 6-7 years for financial records). Delete or anonymize evidence images after 12 months after a case is closed, and anonymize customer PII on a verified erasure request while retaining the financial record (amounts, Stripe ids) required by law.
