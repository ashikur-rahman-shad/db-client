import { redirect } from "next/navigation";
import { currentUser } from "./auth";

export async function pageUser() {
  return (await currentUser()) ?? redirect("/login");
}
