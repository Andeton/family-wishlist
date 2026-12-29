"use client";

import Script from "next/script";
import { useState, useSyncExternalStore } from "react";
import { guessLang, ui } from "@/lib/i18n";

type TelegramWindow = Window & { Telegram?: { WebApp?: { initData?: string; ready?: () => void } } };

const noop = () => () => {};

/** Экран входа. Внутри Telegram входит сам по initData; в обычном браузере объясняет, где взять ссылку. */
export default function Login() {
  const [state, setState] = useState<"idle" | "busy" | "stranger" | "failed">("idle");
  // человек ещё не вошёл, поэтому язык берём у браузера; на сервере — русский
  const lang = useSyncExternalStore(noop, () => guessLang(navigator.language), () => "ru" as const);
  const T = ui(lang);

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
      <meta name="theme-color" content="#14110e" />
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onLoad={tryTelegram} />
      <h1>{T.brand}</h1>
      <p>{T.login[state]}</p>
    </main>
  );
}
