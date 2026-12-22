import { createSupabaseServerClient } from "@/lib/supabase-server";
import { getUserRole } from "@/lib/get-role";
import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import FilesClient from "./FilesClient";
import FileLibraryClient, { type FileLink } from "./FileLibraryClient";
export const dynamic = "force-dynamic";

// الملفات:
// - مكتبة الملفات (الافتراضي): قسم مكتب التصميم بس بيضيف مسار الملف ويختار الأقسام اللي تشوفه (062).
//   كل قسم بيشوف المتاح له بس (الداتابيز هي اللي بتفلتر).
// - ?tab=register: سجل استلام وتسليم الملفات القديم.
export default async function FilesPage({ searchParams }: { searchParams: { tab?: string } }) {
  const supabase = createSupabaseServerClient();
  const { user, role, department } = await getUserRole();
  if (!user) redirect("/login");

  if (searchParams.tab === "register") {
    const [{ data: files }, { data: wos }, { data: items }, { data: supervisors }] = await Promise.all([
      supabase.from("files").select(`
        *,
        work_order:work_orders(wo_number),
        file_items(item:work_order_items(item_no, description)),
        supervisor:technicians(name)
      `).order("id", { ascending: false }),
      supabase.from("work_orders").select("id, wo_number").order("id", { ascending: false }),
      // الملف بيتسجل على بند أو أكتر من بنود الأمر (migrations 025 و 026)
      supabase.from("work_order_items").select("id, wo_id, item_no, description").order("item_no"),
      supabase.from("technicians").select("id, name").eq("grade", "مشرف").order("name"),
    ]);
    return (
      <AppShell role={role}>
        <FilesClient
          initialFiles={files ?? []}
          wos={wos ?? []}
          items={items ?? []}
          supervisors={supervisors ?? []}
          role={role}
        />
      </AppShell>
    );
  }

  const [links, wos, canManage, users] = await Promise.all([
    supabase.from("file_links").select("*, work_order:work_orders(wo_number)").order("created_at", { ascending: false }),
    supabase.from("work_orders").select("id, wo_number").order("id", { ascending: false }),
    supabase.rpc("can_manage_file_links"),
    supabase.from("app_users").select("id, full_name, email"),
  ]);
  if (links.error) throw new Error(links.error.message);
  const userNames: Record<string, string> = Object.fromEntries(
    (users.data ?? []).map(u => [u.id, u.full_name || (u.email ?? "").split("@")[0] || "—"]),
  );

  return (
    <AppShell role={role}>
      <FileLibraryClient
        initialLinks={(links.data ?? []) as FileLink[]}
        wos={wos.data ?? []}
        canManage={canManage.data === true}
        userNames={userNames}
        key={department ?? ""}
      />
    </AppShell>
  );
}
