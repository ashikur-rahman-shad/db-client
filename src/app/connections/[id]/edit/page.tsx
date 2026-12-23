import { notFound } from "next/navigation";
import { ConnectionForm } from "@/components/organisms/ConnectionForm";
import { PageTemplate } from "@/components/templates/PageTemplate";
import { pageUser } from "@/server/page-user";
import { details, findConnection } from "@/server/repos/connections";

export default async function EditConnection({ params }: { params: Promise<{ id: string }> }) {
  const user = await pageUser();
  const row = findConnection(Number((await params).id) || 0);
  if (!row || row.owner_id !== user.id) notFound();
  return <PageTemplate user={user} title={`Edit ${row.name}`}><ConnectionForm initial={details(row)} /></PageTemplate>;
}
