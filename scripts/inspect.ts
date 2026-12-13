import "dotenv/config";
import { db } from "../src/lib/db";

async function main() {
  const cases = await db.refundCase.findMany({
    where: { caseNumber: { not: { startsWith: "RF-2026-H" } } },
    include: { order: true, assessments: { orderBy: { createdAt: "desc" }, take: 1 }, stripeRefunds: true },
    orderBy: { order: { orderNumber: "asc" } },
  });
  for (const c of cases) {
    const a = c.assessments[0];
    console.log(
      [
        c.order.orderNumber,
        c.status.padEnd(22),
        (a?.decision ?? "-").padEnd(17),
        (a?.riskLevel ?? "-").padEnd(8),
        String(a?.recommendedRefundAmount ?? "-").padStart(7),
        String(a?.confidenceScore ?? "-").padStart(3),
        JSON.stringify(a?.appliedPolicyRuleIdsJson ?? []),
        c.stripeRefunds.map((s) => s.status).join(","),
      ].join(" | "),
    );
  }
  await db.$disconnect();
}
main();
