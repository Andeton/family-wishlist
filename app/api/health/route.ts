import { db } from "@/lib/db";

// Проверка после развёртывания: отвечает ли база и какие части настроены. Секретов не раскрывает.
export async function GET() {
  let database = false;
  try {
    const [r] = await db()`select count(*)::int as n from pg_tables where schemaname = 'public'`;
    database = r.n >= 10;
  } catch (e) {
    // причина нужна в журнале сервера; наружу её не отдаём
    const err = e as { code?: string; message?: string };
    console.error("health: database", err.code ?? "", err.message ?? "");
  }
  const ok = database && !!process.env.SESSION_SECRET;
  return Response.json(
    { ok, database, session: !!process.env.SESSION_SECRET, bot: !!process.env.TELEGRAM_BOT_TOKEN },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
