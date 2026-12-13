import type { Metadata } from "next";
import { TrackCase } from "@/components/portal/track-case";

export const metadata: Metadata = { title: "Track your request" };

export default async function TrackPage({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await params;
  return <TrackCase token={caseId} />;
}
