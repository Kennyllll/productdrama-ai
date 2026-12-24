import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { MODE_COOKIE } from "@/lib/novice-flow";
import { trialProject } from "@/lib/trial";

export default async function HomePage() {
  const expert = (await cookies()).get(MODE_COOKIE)?.value === "expert";
  const project = trialProject();
  redirect(expert ? project ? `/projects/${project}/shorts` : "/dashboard" : "/make");
}
