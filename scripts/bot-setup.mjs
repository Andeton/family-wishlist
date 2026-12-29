// Привязывает бота к развёрнутому приложению: npm run bot:setup
// Нужны TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET и APP_URL (https) в окружении или .env.local.
const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret, APP_URL: appUrl } = process.env;
if (!token || !secret || !appUrl?.startsWith("https://")) {
  console.error("Задайте TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET и APP_URL (начинается с https://).");
  process.exit(1);
}
const base = appUrl.replace(/\/$/, "");

async function call(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(`${method}: ${json.description}`);
  console.log(`${method}: ок`);
}

await call("setWebhook", {
  url: `${base}/api/telegram/webhook`,
  secret_token: secret,
  allowed_updates: ["message", "callback_query"],
  drop_pending_updates: true,
});
await call("setMyCommands", {
  commands: [
    { command: "login", description: "Ссылка для входа в браузере" },
    { command: "invite", description: "Пригласить в семью" },
    { command: "birthday", description: "Указать день рождения: /birthday 14.02" },
    { command: "help", description: "Что умеет бот" },
  ],
});
await call("setChatMenuButton", { menu_button: { type: "web_app", text: "Доска", web_app: { url: base } } });
