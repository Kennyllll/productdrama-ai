import { redirect } from "next/navigation";

export default async function ShortCanvasPage({ params }: { params: Promise<{ id: string; videoId: string }> }) {
  const { id, videoId } = await params;
  redirect(`/projects/${id}/shorts/${videoId}`);
}
