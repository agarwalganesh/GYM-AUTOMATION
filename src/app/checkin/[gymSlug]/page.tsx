import { redirect } from "next/navigation";

export default async function CheckInAliasPage({
  params,
}: {
  params: Promise<{ gymSlug: string }>;
}) {
  const { gymSlug } = await params;
  redirect(`/g/${gymSlug}/checkin`);
}
