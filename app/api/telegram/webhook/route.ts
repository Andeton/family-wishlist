import { timingSafeEqual } from "node:crypto";
import { webhookCallback } from "grammy";
import { createBot } from "@/lib/bot";
import { appUrl, webhookSecret } from "@/lib/env";

export const maxDuration = 30;

let handle: ((req: Request) => Promise<Response>) | undefined;

// Сюда Telegram присылает сообщения боту. Запросы без секрета, заданного при setWebhook, отклоняем.
export async function POST(request: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = webhookSecret();
  const url = appUrl();
  if (!token || !secret || !url) return new Response("bot is not configured", { status: 503 });

  const got = Buffer.from(request.headers.get("x-telegram-bot-api-secret-token") ?? "");
  const want = Buffer.from(secret);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return new Response("forbidden", { status: 401 });

  handle ??= webhookCallback(createBot({ token, appUrl: url }), "std/http", { secretToken: secret, timeoutMilliseconds: 25_000 });
  return handle(request);
}
