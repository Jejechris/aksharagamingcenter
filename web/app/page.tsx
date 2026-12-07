import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyAdminSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function InternalRootRedirect() {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get("akshara_admin_session")?.value;

  if (verifyAdminSession(sessionCookie)) {
    redirect("/dashboard");
  }

  redirect("/login");
}
