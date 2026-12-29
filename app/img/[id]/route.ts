import { db } from "@/lib/db";

// Отдаёт фото желания, присланное боту. Файл лежит у Telegram; его прямой адрес содержит токен бота,
// поэтому наружу он не выдаётся — сервер скачивает файл сам. Доступ по идентификатору желания (случайный UUID).
export async function GET(_request: Request, ctx: RouteContext<"/img/[id]">) {
  const { id } = await ctx.params;
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !/^[0-9a-f-]{36}$/.test(id)) return new Response(null, { status: 404 });

  const [w] = await db()`select image_path from wishes where id = ${id} and status <> 'archived'`;
  const fileId = typeof w?.image_path === "string" && w.image_path.startsWith("tg:") ? w.image_path.slice(3) : null;
  if (!fileId) return new Response(null, { status: 404 });

  const api = "https://api.telegram.org";
  const info = await fetch(`${api}/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`, { signal: AbortSignal.timeout(8000) })
    .then((r) => r.json() as Promise<{ ok: boolean; result?: { file_path?: string } }>)
    .catch(() => null);
  const path = info?.ok ? info.result?.file_path : null;
  if (!path) return new Response(null, { status: 404 });

  const file = await fetch(`${api}/file/bot${token}/${path}`, { signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!file?.ok || !file.body) return new Response(null, { status: 502 });
  return new Response(file.body, {
    headers: {
      "content-type": /\.png$/i.test(path) ? "image/png" : /\.webp$/i.test(path) ? "image/webp" : "image/jpeg",
      // адрес меняется вместе с фото (параметр v), поэтому кешировать можно надолго
      "cache-control": "private, max-age=2592000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
