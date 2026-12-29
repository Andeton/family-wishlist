import { db } from "@/lib/db";
import { startSession } from "@/lib/session";
import { verifyInitData } from "@/lib/telegram";

// Вход из Telegram Mini App: клиент присылает initData, сервер проверяет подпись токеном бота.
export async function POST(request: Request) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) return Response.json({ error: "bot_not_configured" }, { status: 503 });

  const body = (await request.json().catch(() => null)) as { initData?: unknown } | null;
  const initData = typeof body?.initData === "string" ? body.initData.slice(0, 4096) : "";
  const user = verifyInitData(initData, botToken);
  if (!user) return Response.json({ error: "bad_signature" }, { status: 401 });

  const rows = await db()`select id from members where telegram_id = ${user.id}`;
  if (!rows[0]) return Response.json({ error: "not_a_member" }, { status: 403 });

  await startSession(rows[0].id);
  return Response.json({ ok: true });
}
