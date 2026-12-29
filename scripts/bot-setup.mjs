// Привязывает бота к развёрнутому приложению: ставит вебхук, команды и кнопку «Доска».
// На Vercel запускается сам после сборки производственной версии (npm run build);
// вручную: npm run bot:setup с TELEGRAM_BOT_TOKEN и APP_URL в окружении или .env.local.
import { createHmac } from "node:crypto";

const env = process.env;
const auto = process.argv.includes("--auto");
const token = env.TELEGRAM_BOT_TOKEN;
const base = (env.APP_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "")).replace(/\/$/, "");
// тот же вывод секрета, что в lib/env.ts
const secret = env.TELEGRAM_WEBHOOK_SECRET || (token ? createHmac("sha256", token).update("telegram-webhook").digest("hex") : "");

if (auto && env.VERCEL_ENV !== "production") process.exit(0);
if (!token || !base.startsWith("https://")) {
  console.log("Бот не привязан: нужны TELEGRAM_BOT_TOKEN и адрес приложения (APP_URL, https).");
  process.exit(auto ? 0 : 1);
}

async function call(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(`${method}: ${json.description}`);
  console.log(`Бот, ${method}: ок`);
}

try {
  await call("setWebhook", { url: `${base}/api/telegram/webhook`, secret_token: secret, allowed_updates: ["message", "callback_query"] });
  // список команд Telegram показывает по языку своего интерфейса: русским — русский, остальным — английский
  await call("setMyCommands", {
    commands: [
      { command: "add", description: "How to add a wish" },
      { command: "list", description: "My wishes" },
      { command: "login", description: "Sign-in link for a browser" },
      { command: "invite", description: "Invite someone to the family" },
      { command: "birthday", description: "Set your birthday: /birthday 14.02" },
      { command: "lang", description: "Язык · Language" },
      { command: "help", description: "What the bot can do" },
    ],
  });
  await call("setMyCommands", {
    language_code: "ru",
    commands: [
      { command: "add", description: "Как добавить желание" },
      { command: "list", description: "Мои желания" },
      { command: "login", description: "Ссылка для входа в браузере" },
      { command: "invite", description: "Пригласить в семью" },
      { command: "birthday", description: "Указать день рождения: /birthday 14.02" },
      { command: "lang", description: "Язык · Language" },
      { command: "help", description: "Что умеет бот" },
    ],
  });
  await call("setChatMenuButton", { menu_button: { type: "web_app", text: "Доска", web_app: { url: base } } });
  console.log(`Бот привязан к ${base}`);
} catch (e) {
  // в сообщении ошибки может оказаться адрес с токеном, поэтому печатаем только суть
  console.error("Бот не привязан:", String(e?.message ?? e).replaceAll(token, "<токен>"));
  process.exit(auto ? 0 : 1);
}
