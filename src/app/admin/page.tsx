import { redirect } from "next/navigation";
import { AdminPanel } from "@/components/organisms/AdminPanel";
import { PageTemplate } from "@/components/templates/PageTemplate";
import { pageUser } from "@/server/page-user";

export default async function Admin() {
  const user = await pageUser();
  if (!user.isAdmin) redirect("/");
  return <PageTemplate user={user} title="Admin" wide><AdminPanel meId={user.id} /></PageTemplate>;
}
