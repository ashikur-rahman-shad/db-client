import { ConnectionForm } from "@/components/organisms/ConnectionForm";
import { PageTemplate } from "@/components/templates/PageTemplate";
import { pageUser } from "@/server/page-user";

export default async function NewConnection() {
  return <PageTemplate user={await pageUser()} title="New connection"><ConnectionForm /></PageTemplate>;
}
