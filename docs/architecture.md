# Architecture

## Principles

1. **AI recommends, humans decide.** The only code path that creates a Stripe refund is `executeApprovedRefund` (`src/lib/cases/executor.ts`). It requires a confirmed `Approval` row from an authorized user.
2. **Deterministic money.** Eligibility is decided by the policy engine and amounts by the refund calculator, both pure functions over integer minor units. The LLM narrates only.
3. **Adapters behind interfaces.** Shopify, Stripe, email and the LLM each have a `mock` and a `live` implementation, chosen by environment variables, so the full demo runs offline.
4. **Everything is traceable.** Each request gets a correlation id, and each sensitive action appends to an immutable audit table.

## Components

| Concern            | Location                     | Notes                                                                                                               |
| ------------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| HTTP layer         | `src/lib/api.ts` (`route()`) | auth, permission check, rate limit, Zod parse, correlation id, standard error envelope                              |
| Case orchestration | `src/lib/cases/service.ts`   | create, analyze, approve, reject, request-info, escalate, assign, note, retry                                       |
| Money movement     | `src/lib/cases/executor.ts`  | revalidate, claim, idempotent Stripe refund, persist, Shopify update, notify                                        |
| Agent              | `src/lib/agent/*`            | `graph.ts` (LangGraph), `tools.ts` (typed, allow-listed), `narrator.ts`, `recommend.ts`, `schemas.ts`, `prompts.ts` |
| Policy engine      | `src/lib/policy-engine/*`    | 16 rules, hard blockers vs soft recommendations, manual-review flags                                                |
| Refund engine      | `src/lib/refund-engine/*`    | `calculate.ts` (breakdown and caps), `risk.ts` (explainable additive scoring)                                       |
| Integrations       | `src/lib/integrations/*`     | `index.ts` picks mock or live per mode                                                                              |
| Security           | `src/lib/security/*`         | AES-GCM, HMAC, rate limit, sanitizer/injection detection, upload validation, signed URLs                            |
| Audit              | `src/lib/audit/index.ts`     | redacting, append-only (DB trigger)                                                                                 |
| UI guard           | `src/proxy.ts`               | redirects unauthenticated `/dashboard` traffic. APIs still enforce auth themselves                                  |

## Data model (summary)

`User`, `Customer`, `Order`, `OrderItem`, `RefundCase` (+ `RefundCaseItem`, `EvidenceAttachment`, `InternalNote`, `CustomerMessage`), `Policy` (versioned), `AgentAssessment` (always tied to a `Policy` version), `Approval`, `StripeRefund` (unique `idempotencyKey`), `WorkflowRun`, `AuditLog`, `IntegrationConnection`, `WebhookEvent` (dedupe).

```mermaid
erDiagram
  Customer ||--o{ Order : places
  Order ||--o{ OrderItem : contains
  Customer ||--o{ RefundCase : opens
  Order ||--o{ RefundCase : about
  RefundCase ||--o{ RefundCaseItem : requests
  RefundCase ||--o{ EvidenceAttachment : has
  RefundCase ||--o{ AgentAssessment : assessed_by
  Policy ||--o{ AgentAssessment : version_used
  AgentAssessment ||--o{ Approval : decided_on
  User ||--o{ Approval : makes
  RefundCase ||--o{ StripeRefund : produces
  RefundCase ||--o{ WorkflowRun : runs
  RefundCase ||--o{ CustomerMessage : exchanges
  RefundCase ||--o{ InternalNote : annotated
```

## Case state machine

```mermaid
stateDiagram-v2
  [*] --> RECEIVED
  RECEIVED --> UNDER_REVIEW: analyze
  UNDER_REVIEW --> PENDING_HUMAN_APPROVAL: recommendation ready
  UNDER_REVIEW --> MORE_INFO_NEEDED: missing information
  MORE_INFO_NEEDED --> UNDER_REVIEW: customer replies / re-run
  PENDING_HUMAN_APPROVAL --> APPROVED: human approves (atomic claim)
  PENDING_HUMAN_APPROVAL --> REJECTED: human rejects
  APPROVED --> REFUND_PROCESSING: executor claims
  REFUND_PROCESSING --> REFUNDED: Stripe succeeded
  REFUND_PROCESSING --> PROCESSING_FAILED: Stripe/Shopify error
  PROCESSING_FAILED --> REFUND_PROCESSING: manager retry (same idempotency key)
  REFUNDED --> CLOSED
  REJECTED --> CLOSED
```

## Approval and execution sequence

```mermaid
sequenceDiagram
  actor M as Manager
  participant UI as Dashboard
  participant API as /api/cases/:id/approve
  participant S as case service
  participant G as LangGraph (paused)
  participant X as executor
  participant ST as Stripe
  participant SH as Shopify
  M->>UI: Approve, tick confirmation, confirm
  UI->>API: POST {confirmed, amount, note}
  API->>S: approveCase (RBAC, tier, caps, notes)
  S->>S: atomic PENDING_HUMAN_APPROVAL -> APPROVED + Approval row + audit
  S->>G: resume with human decision
  G->>X: execute_approved_action
  X->>ST: re-fetch payment, check refundable
  X->>ST: refunds.create(idempotencyKey)
  ST-->>X: refund
  X->>X: persist StripeRefund, REFUNDED, audit
  X->>SH: tag refund-issued + note
  X-->>M: customer e-mail + toast
```

## Concurrency and idempotency

- Status transitions use `updateMany ... where status = X`. Only one caller sees `count = 1`.
- `StripeRefund.idempotencyKey` is unique and derived from the approval id. Stripe also receives it as its `Idempotency-Key`.
- Order totals are only incremented once per refund record (checked via an audit marker inside the transaction).
- The integration test `concurrent approvals produce exactly one refund` fires three simultaneous approvals.

## Configuration modes

| Switch                   | Values                   | Effect                                                       |
| ------------------------ | ------------------------ | ------------------------------------------------------------ |
| `SHOPIFY_MODE`           | `mock` / `live`          | DB-backed demo store vs Admin API                            |
| `STRIPE_MODE`            | `mock` / `test` / `live` | simulator vs real API                                        |
| `STRIPE_REFUNDS_ENABLED` | bool                     | a second guard: the real Stripe API is blocked unless `true` |
| `OPENAI_API_KEY`         | empty / set              | deterministic narrator vs LLM narrator                       |
| `RESEND_API_KEY`         | empty / set              | mock mailer vs Resend                                        |
