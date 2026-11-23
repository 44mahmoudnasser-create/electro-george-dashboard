import { redirect } from "next/navigation";
import { getUserRole } from "@/lib/get-role";
import TempUploadClient from "./TempUploadClient";
export const dynamic = "force-dynamic";

// صفحة رفع مؤقتة (تتشال بعد الرفع)
export default async function TempUploadPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  if (role !== "manager") redirect("/warehouse");
  return <TempUploadClient />;
}
