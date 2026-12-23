import { redirect } from "next/navigation";
import { AuthForm } from "@/components/organisms/AuthForm";
import { AuthTemplate } from "@/components/templates/AuthTemplate";
import { currentUser } from "@/server/auth";
import { hasUsers } from "@/server/repos/users";

export default async function Register() {
  if (await currentUser()) redirect("/");
  return <AuthTemplate><AuthForm mode="register" firstUser={!hasUsers()} /></AuthTemplate>;
}
