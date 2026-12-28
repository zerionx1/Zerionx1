import { currentUser, supabaseRest } from "@/lib/supabase/rest";
import { ok, fail } from "@/lib/security/api-response";
export async function GET(req: Request) {
  const u = await currentUser().catch(() => null);
  if (!u) return fail("AUTH", "Sign in again.", 401);
  const page_offset = Number(new URL(req.url).searchParams.get("offset") || 0);
  if (
    !Number.isSafeInteger(page_offset) ||
    page_offset < 0 ||
    page_offset > 50000
  )
    return fail("PAGE", "Invalid page.", 400);
  try {
    const chats = await supabaseRest<{ total: number }[]>(
      "rpc/zerion_chat_menu",
      { method: "POST", body: JSON.stringify({ page_offset }) },
    );
    return ok({ chats, total: Number(chats[0]?.total ?? 0) });
  } catch {
    return fail("HISTORY", "Couldn't load conversations.", 503);
  }
}
