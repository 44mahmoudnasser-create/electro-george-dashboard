import { NextResponse } from "next/server";
import { currentUser } from "@/lib/warehouse/api-auth";
import { WH_PERMISSION, WH_ROLES, WH_PERMISSION_LABELS } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";

// منح أو سحب صلاحية لدور. المدير بس (صلاحية manage_permissions)
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "يجب تسجيل الدخول" }, { status: 401 });
  if (!(await loadWhPerms(me.role)).has(WH_PERMISSION.managePermissions)) return NextResponse.json({ error: "لا تملك الصلاحية اللازمة" }, { status: 403 });

  const { role, permission, granted } = (await req.json()) as { role: string; permission: string; granted: boolean };
  if (!(WH_ROLES as readonly string[]).includes(role)) return NextResponse.json({ error: "الدور غير صحيح" }, { status: 400 });
  if (!(permission in WH_PERMISSION_LABELS)) return NextResponse.json({ error: "الصلاحية غير صحيحة" }, { status: 400 });

  // ما تقدرش تسحب إدارة الصلاحيات من نفس الدور اللي انت فيه (عشان ماتقفلش نفسك بره)
  if (!granted && permission === WH_PERMISSION.managePermissions && role === me.role) {
    return NextResponse.json({ error: "لا يمكن سحب صلاحية إدارة الصلاحيات من دورك الحالي" }, { status: 400 });
  }

  const query = granted
    ? me.supabase.from("wh_role_permissions").upsert({ role, permission }, { onConflict: "role,permission" })
    : me.supabase.from("wh_role_permissions").delete().eq("role", role).eq("permission", permission);
  const { error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
