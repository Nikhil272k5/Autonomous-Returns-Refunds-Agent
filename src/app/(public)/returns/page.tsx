import type { Metadata } from "next";
import { ReturnPortal } from "@/components/portal/return-portal";

export const metadata: Metadata = { title: "Start a return or refund" };

export default function ReturnsPage() {
  return <ReturnPortal />;
}
