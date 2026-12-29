"use client";

import Script from "next/script";
import { useState } from "react";

type TelegramWindow = Window & { Telegram?: { WebApp?: { initData?: string; ready?: () => void } } };

/** Экран входа. Внутри Telegram входит сам по initData; в обычном браузере объясняет, где взять ссылку. */
export default function Login() {
  const [state, setState] = useState<"idle" | "busy" | "stranger" | "failed">("idle");

  async function tryTelegram() {
    const app = (window as TelegramWindow).Telegram?.WebApp;
    if (!app?.initData) return;
    app.ready?.();
    setState("busy");
    const res = await fetch("/api/auth/telegram", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ initData: app.initData }),
    }).catch(() => null);
    if (res?.ok) location.reload();
    else setState(res?.status === 403 ? "stranger" : "failed");
  }

  return (
    <main className="gate">
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onLoad={tryTelegram} />
      <h1>Наши желания</h1>
      {state === "busy" && <p>Входим через Telegram…</p>}
      {state === "stranger" && <p>Вас пока нет в семье. Попросите у кого-нибудь из родных приглашение.</p>}
      {state === "failed" && <p>Не получилось войти. Закройте окно и откройте приложение из бота ещё раз.</p>}
      {state === "idle" && (
        <p>Откройте приложение из бота в Telegram или попросите у него ссылку для входа командой /login.</p>
      )}
    </main>
  );
}
