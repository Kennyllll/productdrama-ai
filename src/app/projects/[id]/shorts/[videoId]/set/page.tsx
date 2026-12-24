import ShortSetPage, { type ShortSetPageProps } from "@/components/shorts/ShortSetPage";

export const dynamic = "force-dynamic";

export default function Page(props: ShortSetPageProps) {
  return <ShortSetPage {...props} />;
}
