import { Workspace } from "@/components/organisms/Workspace";
import { pageUser } from "@/server/page-user";

export default async function Home() {
  return <Workspace user={await pageUser()} />;
}
