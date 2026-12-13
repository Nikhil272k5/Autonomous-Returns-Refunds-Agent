import { route } from "@/lib/api";
import { dashboardMetrics } from "@/lib/cases/queries";

export const GET = route({ permission: "analytics:view" }, async () => dashboardMetrics());
