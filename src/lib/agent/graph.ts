import { Annotation, Command, END, MemorySaver, START, StateGraph, interrupt } from "@langchain/langgraph";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { db, parseDatabaseUrl } from "@/lib/db";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import type { PolicyEvaluation } from "@/lib/policy-engine/evaluate";
import type { RefundCalculation } from "@/lib/refund-engine/calculate";
import type { RiskAssessment } from "@/lib/refund-engine/risk";
import type { Prisma } from "@/generated/prisma/client";
import { detectPromptInjection } from "@/lib/security/sanitize";
import { executeApprovedRefund, notifyCustomerOfDecision, type ExecutionResult } from "@/lib/cases/executor";
import { getNarrator, rulesNarrator } from "./narrator";
import { baselineDecision, buildRecommendation, reconcileDecision } from "./recommend";
import type { HumanDecision, Recommendation } from "./schemas";
import {
  assessRiskTool,
  calculateRefundTool,
  evaluatePolicyTool,
  fetchActivePolicyTool,
  fetchCustomerHistoryTool,
  fetchPaymentTool,
  fetchShopifyOrderTool,
  loadCaseTool,
} from "./tools";
import type {
  CaseSnapshot,
  CustomerHistory,
  PaymentSnapshot,
  PolicySnapshot,
  SerializedOrder,
  TraceEntry,
  TraceToolCall,
} from "./types";

/** Typed state of RefundResolutionGraph. Must stay JSON-serializable: it is checkpointed to Postgres. */
export const GraphState = Annotation.Root({
  caseId: Annotation<string>(),
  correlationId: Annotation<string>(),
  workflowRunId: Annotation<string>(),
  caseSnap: Annotation<CaseSnapshot | null>(),
  order: Annotation<SerializedOrder | null>(),
  payment: Annotation<PaymentSnapshot | null>(),
  history: Annotation<CustomerHistory | null>(),
  policy: Annotation<PolicySnapshot | null>(),
  evaluation: Annotation<PolicyEvaluation | null>(),
  calculation: Annotation<RefundCalculation | null>(),
  risk: Annotation<RiskAssessment | null>(),
  missingBlocking: Annotation<string[]>(),
  missingInformation: Annotation<string[]>(),
  recommendation: Annotation<Recommendation | null>(),
  assessmentId: Annotation<string | null>(),
  humanDecision: Annotation<HumanDecision | null>(),
  execution: Annotation<ExecutionResult | null>(),
  status: Annotation<string>(),
  trace: Annotation<TraceEntry[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
});
export type RefundGraphState = typeof GraphState.State;
type Update = Partial<RefundGraphState>;

/** Wraps a node: timing, tool-call trace (persisted incrementally), error capture. */
function traced(
  name: string,
  fn: (s: RefundGraphState, tools: TraceToolCall[]) => Promise<{ update: Update; summary: string }>,
) {
  return async (state: RefundGraphState): Promise<Update> => {
    const started = Date.now();
    const tools: TraceToolCall[] = [];
    let entry: TraceEntry;
    try {
      const { update, summary } = await fn(state, tools);
      entry = {
        node: name,
        startedAt: new Date(started).toISOString(),
        durationMs: Date.now() - started,
        status: "ok",
        summary,
        tools,
      };
      await persistTrace(state, entry);
      return { ...update, trace: [entry] };
    } catch (err) {
      entry = {
        node: name,
        startedAt: new Date(started).toISOString(),
        durationMs: Date.now() - started,
        status: "error",
        summary: err instanceof Error ? err.message.slice(0, 300) : "error",
        tools,
      };
      await persistTrace(state, entry).catch(() => undefined);
      throw err;
    }
  };
}

async function persistTrace(state: RefundGraphState, entry: TraceEntry) {
  await db.workflowRun.update({
    where: { id: state.workflowRunId },
    data: { traceJson: [...(state.trace ?? []), entry] as unknown as Prisma.InputJsonValue },
  });
}

const short = (v: unknown, n = 280) => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > n ? s.slice(0, n) + "…" : s;
};
const call = <T>(
  tools: TraceToolCall[],
  tool: string,
  input: unknown,
  out: T,
  view?: (o: T) => unknown,
): T => {
  tools.push({ tool, input: short(input), output: short(view ? view(out) : out) });
  return out;
};

// ---------------------------------------------------------------- Node 1
const intakeValidation = traced("intake_validation", async (s, tools) => {
  const caseSnap = call(tools, "load_case", { caseId: s.caseId }, await loadCaseTool(s.caseId), (c) => ({
    case: c.caseNumber,
    items: c.items.length,
    evidence: c.evidenceCount,
  }));
  const blocking: string[] = [];
  const missing: string[] = [];
  if (caseSnap.items.length === 0) blocking.push("No items were selected for the request");
  if (caseSnap.requestedAmount <= 0) blocking.push("Requested amount is missing");
  if (caseSnap.reason === "OTHER" && !(caseSnap.description ?? "").trim())
    blocking.push("A description is required when the reason is 'Other'");
  // Identity was verified at submission (order number + email match); re-assert it here.
  if (caseSnap.customerEmail.toLowerCase() !== caseSnap.orderEmail.toLowerCase())
    blocking.push("Customer identity could not be verified");
  missing.push(...blocking);
  await audit({
    correlationId: s.correlationId,
    actor: { type: "AI_AGENT", id: s.workflowRunId },
    action: "AI_ASSESSMENT_STARTED",
    entityType: "RefundCase",
    entityId: s.caseId,
    metadata: { workflowRunId: s.workflowRunId },
  });
  return {
    update: { caseSnap, missingBlocking: blocking, missingInformation: missing, status: "INTAKE_DONE" },
    summary: blocking.length
      ? `Missing required data: ${blocking.join("; ")}`
      : "Case data complete; identity verified",
  };
});

// ---------------------------------------------------------------- Node 2
const fetchOrderData = traced("fetch_order_data", async (s, tools) => {
  const snap = s.caseSnap!;
  const order = call(
    tools,
    "fetch_shopify_order",
    { shopifyOrderId: snap.shopifyOrderId },
    await fetchShopifyOrderTool(snap.shopifyOrderId),
    (o) => ({
      order: o.orderNumber,
      items: o.items.length,
      fulfillment: o.fulfillmentStatus,
      tracking: !!o.trackingNumber,
    }),
  );
  const payment = call(
    tools,
    "fetch_payment",
    { orderNumber: order.orderNumber },
    await fetchPaymentTool(order),
    (p) => ({
      amount: p.amount,
      refunded: p.amountRefunded,
      refundable: p.refundable,
      error: p.lookupError,
    }),
  );
  const history = call(
    tools,
    "fetch_customer_history",
    { customerId: snap.customerId },
    await fetchCustomerHistoryTool(snap.customerId, snap.id),
  );
  return {
    update: { order, payment, history },
    summary: `Order #${order.orderNumber}: ${order.items.length} line items, payment refundable=${payment.refundable}`,
  };
});

// ---------------------------------------------------------------- Node 3
const fetchPolicy = traced("fetch_policy", async (s, tools) => {
  const policy = call(tools, "fetch_active_policy", {}, await fetchActivePolicyTool(), (p) => ({
    name: p.name,
    version: p.version,
  }));
  await audit({
    correlationId: s.correlationId,
    actor: { type: "AI_AGENT", id: s.workflowRunId },
    action: "POLICY_VERSION_USED",
    entityType: "RefundCase",
    entityId: s.caseId,
    metadata: { policyId: policy.id, version: policy.version },
  });
  return { update: { policy }, summary: `Active policy: ${policy.name} v${policy.version}` };
});

// ---------------------------------------------------------------- Node 4
const determineEligibility = traced("determine_eligibility", async (s, tools) => {
  const evaluation = call(
    tools,
    "evaluate_policy",
    { case: s.caseSnap!.caseNumber, policyVersion: s.policy!.version },
    evaluatePolicyTool({
      caseSnap: s.caseSnap!,
      order: s.order!,
      payment: s.payment!,
      history: s.history!,
      rules: s.policy!.rules,
    }),
    (e) => ({
      eligible: e.eligible,
      blockers: e.hardBlockers.map((b) => b.ruleId),
      review: e.manualReviewReasons.map((b) => b.ruleId),
      returnRequired: e.returnRequired,
      rules: e.appliedRuleIds,
    }),
  );
  return {
    update: { evaluation, missingInformation: [...s.missingInformation, ...evaluation.missingInformation] },
    summary: evaluation.eligible
      ? `Eligible (rules ${evaluation.appliedRuleIds.join(", ")})`
      : `Hard blockers: ${evaluation.ineligibilityReasons.join(" | ")}`,
  };
});

// ---------------------------------------------------------------- Node 5
const calculateRefundNode = traced("calculate_refund", async (s, tools) => {
  const calculation = call(
    tools,
    "calculate_refund",
    { deterministic: true },
    calculateRefundTool({
      caseSnap: s.caseSnap!,
      order: s.order!,
      payment: s.payment!,
      evaluation: s.evaluation!,
    }),
    (c) => ({
      subtotal: c.itemSubtotal,
      tax: c.tax,
      shipping: c.shipping,
      restocking: c.restockingFee,
      label: c.returnLabelFee,
      final: c.finalRefund,
      max: c.maximumRefundable,
    }),
  );
  return {
    update: { calculation },
    summary: `Final refund ${calculation.finalRefund} minor units (max refundable ${calculation.maximumRefundable})`,
  };
});

// ---------------------------------------------------------------- Node 6
const evaluateRisk = traced("evaluate_risk", async (s, tools) => {
  const risk = call(
    tools,
    "assess_risk",
    {},
    assessRiskTool({
      caseSnap: s.caseSnap!,
      order: s.order!,
      history: s.history!,
      rules: s.policy!.rules,
      emailMatchesOrder: s.caseSnap!.customerEmail.toLowerCase() === s.order!.customer.email.toLowerCase(),
    }),
    (r) => ({ level: r.level, score: r.score, factors: r.factors.map((f) => f.code) }),
  );
  return { update: { risk }, summary: `Risk ${risk.level} (score ${risk.score})` };
});

// ---------------------------------------------------------------- Node 7
const generateRecommendation = traced("generate_recommendation", async (s, tools) => {
  const snap = s.caseSnap!;
  const base = baselineDecision({
    missingBlocking: s.missingBlocking,
    missingInformation: s.missingInformation,
    evaluation: s.evaluation,
    calculation: s.calculation,
    risk: s.risk,
  });
  const facts = {
    caseSnap: snap,
    baselineDecision: base.decision,
    baselineConfidence: base.confidence,
    evaluation: s.evaluation,
    calculation: s.calculation,
    risk: s.risk,
    missingInformation: s.missingInformation,
    policyLabel: `${s.policy!.name} v${s.policy!.version}`,
    currency: snap.currency,
    customerFirstName: s.order?.customer.firstName || "there",
  };
  const narrator = getNarrator();
  let source = narrator.source as string;
  let narrative;
  try {
    narrative = await narrator.narrate(facts);
  } catch (err) {
    // LLM unavailable or returned invalid structured output: fall back to the deterministic narrator.
    source = "rules(fallback)";
    tools.push({
      tool: "llm_narrate",
      input: narrator.source,
      output: `failed: ${err instanceof Error ? err.message.slice(0, 120) : "error"}`,
    });
    narrative = await rulesNarrator.narrate(facts);
  }
  const { decision, confidence, note } = reconcileDecision(base.decision, base.confidence, narrative);
  const injection = detectPromptInjection(snap.description);
  const recommendation = buildRecommendation({
    decision,
    confidence,
    narrative,
    note: [
      note,
      injection
        ? "Customer text contained instruction-like content; it was treated as data and ignored."
        : "",
    ]
      .filter(Boolean)
      .join(" "),
    evaluation: s.evaluation,
    calculation: s.calculation,
    risk: s.risk,
    missingInformation: s.missingInformation,
    currency: snap.currency,
  });
  tools.push({ tool: "validate_output_schema", input: "recommendationSchema", output: "valid" });

  const approverRole = s.evaluation?.requiredApproverRole ?? "MANAGER";
  const assessment = await db.$transaction(async (tx) => {
    const a = await tx.agentAssessment.create({
      data: {
        refundCaseId: s.caseId,
        workflowRunId: s.workflowRunId,
        policyId: s.policy!.id,
        decision: recommendation.decision,
        confidenceScore: recommendation.confidenceScore,
        eligibilityStatus: recommendation.eligibilityStatus,
        recommendedRefundAmount: recommendation.recommendedRefundAmount,
        maximumRefundAmount: s.calculation?.maximumRefundable ?? 0,
        refundCalculationJson: (s.calculation ?? {}) as unknown as Prisma.InputJsonValue,
        riskLevel: recommendation.riskLevel,
        riskScore: s.risk?.score ?? 0,
        riskFactorsJson: (s.risk?.factors ?? []) as unknown as Prisma.InputJsonValue,
        reasoningSummary: recommendation.reasoningSummary,
        customerMessageDraft: recommendation.customerMessageDraft,
        internalReviewerNotes: recommendation.internalReviewerNotes,
        missingInformationJson: recommendation.missingInformation,
        appliedPolicyRuleIdsJson: recommendation.policyRuleIdsApplied,
        recommendedRefundType: recommendation.recommendedRefundType,
        rawModelOutputJson: {
          source,
          narrative,
          recommendation,
          reconcile: note,
          evaluation: s.evaluation,
        } as unknown as Prisma.InputJsonValue,
      },
    });
    await tx.refundCase.update({
      where: { id: s.caseId },
      data: {
        status: "PENDING_HUMAN_APPROVAL",
        requiredApproverRole: approverRole,
        priority:
          recommendation.riskLevel === "CRITICAL"
            ? "URGENT"
            : recommendation.riskLevel === "HIGH"
              ? "HIGH"
              : undefined,
      },
    });
    await tx.workflowRun.update({
      where: { id: s.workflowRunId },
      data: { status: "PENDING_HUMAN_APPROVAL" },
    });
    await audit(
      {
        correlationId: s.correlationId,
        actor: { type: "AI_AGENT", id: s.workflowRunId },
        action: "AI_RECOMMENDATION",
        entityType: "RefundCase",
        entityId: s.caseId,
        next: {
          assessmentId: a.id,
          decision: recommendation.decision,
          amount: recommendation.recommendedRefundAmount,
          risk: recommendation.riskLevel,
          confidence: recommendation.confidenceScore,
        },
        metadata: { policyVersion: s.policy!.version, source },
      },
      tx,
    );
    await audit(
      {
        correlationId: s.correlationId,
        actor: { type: "AI_AGENT", id: s.workflowRunId },
        action: "AI_ASSESSMENT_COMPLETED",
        entityType: "RefundCase",
        entityId: s.caseId,
        metadata: { assessmentId: a.id },
      },
      tx,
    );
    return a;
  });
  return {
    update: { recommendation, assessmentId: assessment.id, status: "PENDING_HUMAN_APPROVAL" },
    summary: `${recommendation.decision} (confidence ${recommendation.confidenceScore}) via ${source}; narrative ${decision === base.decision ? "aligned" : "reconciled"}`,
  };
});

// ---------------------------------------------------------------- Node 8
/**
 * MANDATORY human checkpoint. The graph is persisted here and nothing downstream (Stripe/Shopify/email)
 * can run until a human decision is supplied through `Command({ resume })` by the approval service.
 */
const humanApproval = async (s: RefundGraphState): Promise<Update> => {
  const decision = interrupt({
    kind: "HUMAN_APPROVAL_REQUIRED",
    caseId: s.caseId,
    assessmentId: s.assessmentId,
    recommendedAmount: s.recommendation?.recommendedRefundAmount ?? 0,
  }) as HumanDecision;
  return { humanDecision: decision, status: "HUMAN_DECIDED" };
};

// ---------------------------------------------------------------- Node 9
const executeApprovedAction = traced("execute_approved_action", async (s, tools) => {
  const d = s.humanDecision!;
  // The executor re-reads the Approval row from the DB and re-verifies approver role/amount: graph state is not trusted.
  const result = await executeApprovedRefund({
    caseId: s.caseId,
    approvalId: d.approvalId,
    correlationId: s.correlationId,
    workflowRunId: s.workflowRunId,
  });
  tools.push({
    tool: "stripe_refund",
    input: short({ approvalId: d.approvalId }),
    output: short(
      result.ok ? { ok: true, refundId: result.stripeRefundId } : { ok: false, error: result.error },
    ),
  });
  return {
    update: { execution: result, status: result.ok ? "REFUNDED" : "PROCESSING_FAILED" },
    summary: result.ok
      ? "Stripe refund succeeded; Shopify/customer updated"
      : `Execution failed: ${result.error}`,
  };
});

// ---------------------------------------------------------------- Node 10
const handleException = traced("handle_exception", async (s) => {
  const err = s.execution?.error ?? "unknown";
  await db.workflowRun.update({
    where: { id: s.workflowRunId },
    data: { status: "FAILED", errorMessage: err.slice(0, 500), finishedAt: new Date() },
  });
  return {
    update: { status: "PROCESSING_FAILED" },
    summary: "Marked PROCESSING_FAILED; manager notified; safe manual retry available (idempotent)",
  };
});

const finalize = traced("finalize", async (s) => {
  const d = s.humanDecision!;
  if (d.action !== "APPROVE") {
    await notifyCustomerOfDecision({
      caseId: s.caseId,
      kind: d.action === "REJECT" ? "REJECTED" : "MORE_INFO",
      body: d.message,
      correlationId: s.correlationId,
    });
  }
  await db.workflowRun.update({
    where: { id: s.workflowRunId },
    data: { status: "COMPLETED", finishedAt: new Date() },
  });
  return { update: { status: "COMPLETED" }, summary: `Workflow completed after human action ${d.action}` };
});

// ---------------------------------------------------------------- Graph
const routeAfterIntake = (s: RefundGraphState) =>
  s.missingBlocking.length > 0 ? "fetch_policy" : "fetch_order_data";
const routeAfterPolicy = (s: RefundGraphState) =>
  s.missingBlocking.length > 0 ? "generate_recommendation" : "determine_eligibility";
const routeAfterHuman = (s: RefundGraphState) =>
  s.humanDecision?.action === "APPROVE" ? "execute_approved_action" : "finalize";
const routeAfterExecute = (s: RefundGraphState) => (s.execution?.ok ? "finalize" : "handle_exception");

export function buildRefundResolutionGraph(checkpointer: BaseCheckpointSaver) {
  return new StateGraph(GraphState)
    .addNode("intake_validation", intakeValidation)
    .addNode("fetch_order_data", fetchOrderData)
    .addNode("fetch_policy", fetchPolicy)
    .addNode("determine_eligibility", determineEligibility)
    .addNode("calculate_refund", calculateRefundNode)
    .addNode("evaluate_risk", evaluateRisk)
    .addNode("generate_recommendation", generateRecommendation)
    .addNode("human_approval", humanApproval)
    .addNode("execute_approved_action", executeApprovedAction)
    .addNode("handle_exception", handleException)
    .addNode("finalize", finalize)
    .addEdge(START, "intake_validation")
    .addConditionalEdges("intake_validation", routeAfterIntake, ["fetch_policy", "fetch_order_data"])
    .addEdge("fetch_order_data", "fetch_policy")
    .addConditionalEdges("fetch_policy", routeAfterPolicy, [
      "generate_recommendation",
      "determine_eligibility",
    ])
    .addEdge("determine_eligibility", "calculate_refund")
    .addEdge("calculate_refund", "evaluate_risk")
    .addEdge("evaluate_risk", "generate_recommendation")
    .addEdge("generate_recommendation", "human_approval")
    .addConditionalEdges("human_approval", routeAfterHuman, ["execute_approved_action", "finalize"])
    .addConditionalEdges("execute_approved_action", routeAfterExecute, ["finalize", "handle_exception"])
    .addEdge("handle_exception", END)
    .addEdge("finalize", END)
    .compile({ checkpointer });
}

// ---------------------------------------------------------------- Runtime
const g = globalThis as unknown as {
  __refundGraph?: Promise<ReturnType<typeof buildRefundResolutionGraph>>;
  __memorySaver?: MemorySaver;
};

async function createCheckpointer(): Promise<BaseCheckpointSaver> {
  if (env().AGENT_CHECKPOINTER === "memory") return (g.__memorySaver ??= new MemorySaver());
  const { connectionString } = parseDatabaseUrl(env().DATABASE_URL);
  // Dedicated schema keeps LangGraph tables out of Prisma's migration scope.
  const saver = PostgresSaver.fromConnString(connectionString, { schema: "langgraph" });
  await saver.setup();
  return saver;
}

export function getRefundGraph() {
  g.__refundGraph ??= createCheckpointer().then(buildRefundResolutionGraph);
  return g.__refundGraph;
}

const emptyInput = {
  caseSnap: null,
  order: null,
  payment: null,
  history: null,
  policy: null,
  evaluation: null,
  calculation: null,
  risk: null,
  missingBlocking: [],
  missingInformation: [],
  recommendation: null,
  assessmentId: null,
  humanDecision: null,
  execution: null,
  status: "STARTED",
};

/** Runs nodes 1–8 and pauses at the human approval interrupt. */
export async function startRefundWorkflow(args: {
  caseId: string;
  correlationId: string;
  workflowRunId: string;
  threadId: string;
}) {
  const graph = await getRefundGraph();
  return graph.invoke(
    {
      ...emptyInput,
      caseId: args.caseId,
      correlationId: args.correlationId,
      workflowRunId: args.workflowRunId,
    },
    { configurable: { thread_id: args.threadId } },
  );
}

/** Supplies the human decision to a paused thread and runs the remainder (nodes 9, 10, finalize). */
export async function resumeRefundWorkflow(threadId: string, decision: HumanDecision) {
  const graph = await getRefundGraph();
  return graph.invoke(new Command({ resume: decision }), { configurable: { thread_id: threadId } });
}

export async function isThreadPaused(threadId: string): Promise<boolean> {
  const graph = await getRefundGraph();
  const state = await graph.getState({ configurable: { thread_id: threadId } });
  return state.next.includes("human_approval");
}
