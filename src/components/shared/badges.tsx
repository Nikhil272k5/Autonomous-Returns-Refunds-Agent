import { cn, formatMoney, titleCase } from "@/lib/utils";

type Tone = "blue" | "green" | "yellow" | "red" | "purple" | "slate" | "orange";
const TONES: Record<Tone, string> = {
  blue: "bg-blue-50 text-blue-800 ring-blue-200",
  green: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  yellow: "bg-amber-50 text-amber-900 ring-amber-200",
  orange: "bg-orange-50 text-orange-900 ring-orange-200",
  red: "bg-red-50 text-red-800 ring-red-200",
  purple: "bg-violet-50 text-violet-800 ring-violet-200",
  slate: "bg-slate-100 text-slate-700 ring-slate-200",
};

export function Badge({
  tone = "slate",
  className,
  children,
}: {
  tone?: Tone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const STATUS_TONE: Record<string, Tone> = {
  RECEIVED: "blue",
  UNDER_REVIEW: "blue",
  MORE_INFO_NEEDED: "yellow",
  PENDING_HUMAN_APPROVAL: "orange",
  APPROVED: "green",
  REFUND_PROCESSING: "blue",
  PROCESSING_FAILED: "red",
  REFUNDED: "green",
  REJECTED: "red",
  CLOSED: "slate",
};
export const INTERNAL_STATUS_LABEL: Record<string, string> = {
  RECEIVED: "Received",
  UNDER_REVIEW: "Under Review",
  MORE_INFO_NEEDED: "More Info Needed",
  PENDING_HUMAN_APPROVAL: "Pending Approval",
  APPROVED: "Approved",
  REFUND_PROCESSING: "Refund Processing",
  PROCESSING_FAILED: "Processing Failed",
  REFUNDED: "Refunded",
  REJECTED: "Rejected",
  CLOSED: "Closed",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return (
    <Badge tone={STATUS_TONE[status] ?? "slate"}>
      {label ?? INTERNAL_STATUS_LABEL[status] ?? titleCase(status)}
    </Badge>
  );
}

const RISK_TONE: Record<string, Tone> = { LOW: "green", MEDIUM: "yellow", HIGH: "orange", CRITICAL: "red" };
export function RiskBadge({ level }: { level: string | null | undefined }) {
  if (!level) return <span className="text-slate-500">—</span>;
  return <Badge tone={RISK_TONE[level]}>{titleCase(level)} risk</Badge>;
}

const PRIORITY_TONE: Record<string, Tone> = { LOW: "slate", NORMAL: "blue", HIGH: "orange", URGENT: "red" };
export function CasePriorityBadge({ priority }: { priority: string }) {
  return <Badge tone={PRIORITY_TONE[priority] ?? "slate"}>{titleCase(priority)}</Badge>;
}

const DECISION_TONE: Record<string, Tone> = {
  APPROVE: "green",
  PARTIAL_APPROVE: "green",
  RETURN_REQUIRED: "blue",
  REJECT: "red",
  REQUEST_MORE_INFO: "yellow",
  MANUAL_REVIEW: "orange",
};
export function DecisionBadge({ decision }: { decision: string | null | undefined }) {
  if (!decision) return <span className="text-slate-500">Not assessed</span>;
  return (
    <Badge
      tone="purple"
      className={cn(
        DECISION_TONE[decision] === "red" && "bg-red-50 text-red-800 ring-red-200",
        DECISION_TONE[decision] === "green" && "bg-emerald-50 text-emerald-800 ring-emerald-200",
        DECISION_TONE[decision] === "orange" && "bg-orange-50 text-orange-900 ring-orange-200",
        DECISION_TONE[decision] === "yellow" && "bg-amber-50 text-amber-900 ring-amber-200",
        DECISION_TONE[decision] === "blue" && "bg-blue-50 text-blue-800 ring-blue-200",
      )}
    >
      {titleCase(decision)}
    </Badge>
  );
}

export function MoneyDisplay({
  cents,
  currency = "USD",
  className,
  strong,
}: {
  cents: number;
  currency?: string;
  className?: string;
  strong?: boolean;
}) {
  return (
    <span className={cn("tabular-nums", strong && "font-semibold", className)}>
      {formatMoney(cents, currency)}
    </span>
  );
}
