# Agent workflow: `RefundResolutionGraph`

Implemented with LangGraph (`src/lib/agent/graph.ts`). Each run has a `WorkflowRun` row (status, thread id) and persists checkpoints in PostgreSQL, so a paused approval survives restarts.

| #   | Node                      | Responsibility                                                                                                                       | Tools used                                                              |
| --- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| 1   | `intake_validation`       | Verify the case is complete and the identity was verified. Detect missing fields, and prepare a request-for-information if needed    | `loadCaseTool`                                                          |
| 2   | `fetch_order_data`        | Order, line items, fulfillment, tracking, payment, prior refunds, customer history, categories                                       | `fetchShopifyOrderTool`, `fetchPaymentTool`, `fetchCustomerHistoryTool` |
| 3   | `fetch_policy`            | Load the active published policy version (recorded on the assessment) and its customer text                                          | `fetchActivePolicyTool`                                                 |
| 4   | `determine_eligibility`   | Deterministic policy evaluation: window, returnable, duplicates, evidence, return shipment, manual review                            | `evaluatePolicyTool`                                                    |
| 5   | `calculate_refund`        | Subtotal, discounts, tax, shipping, restocking fee, label fee, prior refunds, cap. **Pure code**                                     | `calculateRefundTool`                                                   |
| 6   | `evaluate_risk`           | Additive, explainable risk (LOW to CRITICAL). HIGH and CRITICAL force manual review                                                  | `assessRiskTool`                                                        |
| 7   | `generate_recommendation` | LLM (or rules narrator) writes the summary and customer draft. The result is reconciled with the deterministic outcome and validated | `recommendationSchema`                                                  |
| 8   | `human_approval`          | `interrupt()`: checkpoint and wait. Case becomes `PENDING_HUMAN_APPROVAL`                                                            | none                                                                    |
| 9   | `execute_approved_action` | Only on an approved human decision: revalidate, idempotent Stripe refund, Shopify tag, e-mail                                        | `executeApprovedRefund` (not in the LLM tool allow-list)                |
| 10  | `handle_exception`        | On Stripe/Shopify failure: `PROCESSING_FAILED`, audit, notify the manager. No blind retry                                            | none                                                                    |

`finalize` handles reject and request-info decisions made while the graph is paused.

## Routing

- After node 1, a missing-info case skips straight to `fetch_policy` and then to recommendation.
- A hard blocker (for example, outside the window) still computes a recommendation, so the reviewer sees why.
- Only a human `APPROVE` resumes into node 9. Reject, request-info and escalate go to `finalize`.

## Structured output

`recommendationSchema` (Zod) requires: `decision` (APPROVE, PARTIAL_APPROVE, REJECT, REQUEST_MORE_INFO, MANUAL_REVIEW, RETURN_REQUIRED), `confidenceScore` 0-100, `eligibilityStatus`, `recommendedRefundAmount` (minor units), `currency`, `refundMethod`, `returnRequired`, `policyRuleIdsApplied`, `reasoningSummary`, `customerMessageDraft`, `internalReviewerNotes`, `missingInformation`, `riskLevel`, `riskFactors`, `requiresHumanApproval: true` (literal), `recommendedNextStep`.

## Guardrails

- **Reconciliation:** the model's decision can only become _more_ conservative than the deterministic result. The amount always comes from the calculator and is capped at the maximum refundable.
- **High and critical risk** is never presented as a quick approval. The UI forces an acknowledgement and a note.
- **Prompt injection:** customer text is sanitized, length-limited, wrapped in an `<untrusted_customer_input>` block, and scanned for instruction patterns (which raise a risk factor). The seeded case 1004 demonstrates this.
- **No chain-of-thought exposure:** only a concise reasoning summary, policy citations and the node trace (inputs and outputs of deterministic steps) are shown.
- **Tools:** a fixed allow-list (`TOOL_ALLOWLIST` in `tools.ts`) of typed functions. There is no SQL, HTTP or shell tool.

## System prompt

The internal prompt (`src/lib/agent/prompts.ts`) is the RefundOps AI decision-support prompt from the specification. It states that the agent can't issue refunds, must not invent facts, must use tool-calculated amounts, and must not reveal internal fraud logic to customers.

## Trace

`GET /api/cases/:id/workflow-trace` returns each node's start and end time, status and a summarized output. The dashboard shows it in the _Workflow trace_ drawer. Every run also writes audit events: `AI_ASSESSMENT_STARTED`, `POLICY_VERSION_APPLIED`, `AI_RECOMMENDATION_PRODUCED`, `AI_ASSESSMENT_COMPLETED`.
