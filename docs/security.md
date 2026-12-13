# Security

## Threat model (short)

| Threat                                       | Mitigation                                                                                                                                                                    |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI issues an unauthorized refund             | The agent has no refund tool. `executeApprovedRefund` needs a confirmed `Approval` row from an ADMIN/MANAGER, the case in `APPROVED`, and it re-validates payment state first |
| Duplicate refund (double click, retry, race) | Atomic `updateMany` status claims, a unique `StripeRefund.idempotencyKey`, Stripe `Idempotency-Key`, a post-failure no-blind-retry policy                                     |
| Privilege escalation                         | RBAC checked server-side in `route()` on every endpoint. Approval tiers by amount. Escalated cases require ADMIN                                                              |
| Order enumeration / PII leak                 | Lookup requires order number plus e-mail with a generic failure message. Tracking uses a 192-bit token. Rate limits on public endpoints                                       |
| Prompt injection                             | Customer text is untrusted, sanitized, delimited and scanned. Tools are allow-listed. The model can't relax decisions, change amounts or reach money tools                    |
| Leaking internal logic                       | Customer APIs return a whitelisted DTO (status label, items, amount, messages). No risk, AI or notes                                                                          |
| Tampering with history                       | `AuditLog` rejects UPDATE, DELETE and TRUNCATE through a DB trigger. Secrets are redacted before writing                                                                      |
| Forged webhooks                              | Stripe signature verification, Shopify HMAC-SHA256 on the raw body (timing-safe compare), event-id dedupe                                                                     |
| Malicious upload                             | MIME allow-list (JPG, PNG, WEBP, PDF), size cap, magic-byte check, random storage key, a scan interface, access only through signed expiring URLs                             |
| Secret exposure                              | Env vars only. The integrations API returns booleans and masked hints. Optional AES-256-GCM at-rest encryption. Nothing secret is sent to the client                          |
| Session theft / CSRF                         | HttpOnly, SameSite=Lax, `Secure` when `APP_URL` is https. JSON-only mutations. The proxy redirects unauthenticated page loads                                                 |
| Info disclosure via errors                   | One error envelope with a code, a generic message and a correlation id. Details are logged server-side only                                                                   |

## Controls checklist

- [x] Server-side Zod validation on all inputs, with allow-listed sort fields
- [x] Parameterized queries only (Prisma)
- [x] Security headers (nosniff, frame deny, HSTS, referrer, permissions policy)
- [x] Servers bind to `127.0.0.1`. The container binds inside its namespace and is published to loopback only
- [x] Structured JSON logs without secrets or PII (e-mail bodies are logged by length only)
- [x] `npm audit` clean at the time of writing, and CI fails on high severity
- [x] Non-root container, dropped capabilities, read-only root filesystem for the app
- [ ] Antivirus (interface only), SSO/MFA (documented), Redis rate limiting (documented)

## Roles

| Role          | Capabilities                                                                             |
| ------------- | ---------------------------------------------------------------------------------------- |
| VIEWER        | Read-only dashboards, cases and audit logs                                               |
| SUPPORT_AGENT | + analyze, notes, assign, request info, escalate (submit for approval). **No approvals** |
| MANAGER       | + approve/reject up to the admin threshold, retry failed processing, edit policy drafts  |
| ADMIN         | + approve any amount, publish policies, manage integrations and team                     |

## Audit events (non-exhaustive)

`CASE_CREATED`, `AI_ASSESSMENT_REQUESTED/STARTED/COMPLETED`, `POLICY_VERSION_APPLIED`, `AI_RECOMMENDATION_PRODUCED`, `RECOMMENDATION_VIEWED`, `REFUND_APPROVED`, `APPROVAL_DENIED`, `AMOUNT_OVERRIDE`, `REFUND_REJECTED`, `INFO_REQUESTED`, `CASE_ESCALATED`, `CASE_ASSIGNED`, `STRIPE_REFUND_REQUESTED`, `STRIPE_REFUND_RESPONSE`, `ORDER_REFUND_APPLIED`, `SHOPIFY_ORDER_UPDATED`, `CUSTOMER_EMAIL_SENT`, `REFUND_PROCESSING_FAILED`, `REFUND_RETRY_REQUESTED`, `POLICY_*`, `USER_ROLE_CHANGED`, `INTEGRATION_TESTED`. Each row holds timestamp, actor type (CUSTOMER, AI_AGENT, USER, SYSTEM), actor id, entity, previous and new value, correlation id (the workflow run for agent actions), and success or failure.

## Privacy and retention

- The customer portal asks for explicit consent before submitting.
- Do not put PII in logs. Use case ids.
- Suggested retention: financial and audit records for 6-7 years (per jurisdiction), evidence files for 12 months after closure, and inbound customer messages for 24 months.
- **Erasure/anonymization workflow (stub):** on a verified request, set `Customer.anonymizedAt`, replace name, e-mail and phone with irreversible placeholders, delete evidence files and `customerDescription`, and keep order and refund amounts for accounting. The audit table is not edited. It holds ids, not PII.

## Production hardening checklist

1. `DEMO_AUTH_ENABLED=false` and SSO/OIDC with MFA for ADMIN and MANAGER.
2. TLS 1.2+ at the edge (TLS 1.3 preferred) and `APP_URL=https://...`.
3. Managed secrets (Vault / Key Protect / Secrets Manager) and rotation for `AUTH_SECRET`, `ENCRYPTION_KEY`, Stripe and Shopify tokens.
4. Object storage with server-side encryption and a malware scanner for evidence.
5. Redis-backed rate limiting and a WAF.
6. Mend/Dependabot scanning, SAST in CI, and image scanning with signature verification.
7. Alerting on `APPROVAL_DENIED`, `REFUND_PROCESSING_FAILED` and webhook signature failures. Retain security logs at least 90 days.
