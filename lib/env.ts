import { createHmac } from "node:crypto";

/** Публичный адрес приложения: заданный явно или производственный домен Vercel. */
export function appUrl(env: NodeJS.ProcessEnv = process.env) {
  const url = env.APP_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return url.replace(/\/$/, "") || null;
}

/** Секрет вебхука. Если не задан отдельно, выводится из токена бота: знать его может только тот, у кого есть токен. */
export function webhookSecret(env: NodeJS.ProcessEnv = process.env) {
  if (env.TELEGRAM_WEBHOOK_SECRET) return env.TELEGRAM_WEBHOOK_SECRET;
  return env.TELEGRAM_BOT_TOKEN ? createHmac("sha256", env.TELEGRAM_BOT_TOKEN).update("telegram-webhook").digest("hex") : null;
}
