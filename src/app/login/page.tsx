import { redirect } from "next/navigation";
import { AuthForm } from "@/components/organisms/AuthForm";
import { AuthTemplate } from "@/components/templates/AuthTemplate";
import { currentUser } from "@/server/auth";
import { hasUsers } from "@/server/repos/users";

export default async function Login() {
  if (await currentUser()) redirect("/");
  if (!hasUsers()) redirect("/register");
  return <AuthTemplate><AuthForm mode="login" /></AuthTemplate>;
}
