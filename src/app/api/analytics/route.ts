import { route } from "@/lib/api";
import { analyticsData } from "@/lib/cases/queries";

export const GET = route({ permission: "analytics:view" }, async () => analyticsData());
