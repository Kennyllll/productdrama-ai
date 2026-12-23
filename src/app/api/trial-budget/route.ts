import { trialProject, trialSpend } from "@/lib/trial";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(trialProject() ? trialSpend() : null, {
    headers: { "Cache-Control": "no-store" },
  });
}
