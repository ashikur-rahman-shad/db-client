import { ConnectionForm } from "@/components/organisms/ConnectionForm";
import { PageTemplate } from "@/components/templates/PageTemplate";
import { pageUser } from "@/server/page-user";

export default async function NewConnection({ searchParams }: { searchParams: Promise<{ folder?: string }> }) {
  const user = await pageUser();
  return <PageTemplate user={user} title="New connection"><ConnectionForm folderId={Number((await searchParams).folder) || undefined} /></PageTemplate>;
}
