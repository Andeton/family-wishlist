import { describe, expect, it } from "vitest";
import { appUrl, webhookSecret } from "@/lib/env";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

describe("настройки окружения", () => {
  it("адрес: явный важнее домена Vercel, без хвостового слэша", () => {
    expect(appUrl(env({ APP_URL: "https://a.test/", VERCEL_PROJECT_PRODUCTION_URL: "b.vercel.app" }))).toBe("https://a.test");
    expect(appUrl(env({ VERCEL_PROJECT_PRODUCTION_URL: "b.vercel.app" }))).toBe("https://b.vercel.app");
    expect(appUrl(env({}))).toBeNull();
  });
  it("секрет вебхука выводится из токена, годится для Telegram и не раскрывает токен", () => {
    const s = webhookSecret(env({ TELEGRAM_BOT_TOKEN: "123:ABC" }))!;
    expect(s).toMatch(/^[A-Za-z0-9_-]{1,256}$/);
    expect(s).not.toContain("ABC");
    expect(webhookSecret(env({ TELEGRAM_BOT_TOKEN: "123:ABD" }))).not.toBe(s);
    expect(webhookSecret(env({ TELEGRAM_BOT_TOKEN: "123:ABC", TELEGRAM_WEBHOOK_SECRET: "own" }))).toBe("own");
    expect(webhookSecret(env({}))).toBeNull();
  });
});
