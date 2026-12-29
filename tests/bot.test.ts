import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createBot, MENU, nextOccurrence } from "@/lib/bot";
import { getMember } from "@/lib/data";
import { imageSrc } from "@/lib/data";
import { db } from "@/lib/db";
import { hashToken } from "@/lib/tokens";

const sql = db();
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- полезная нагрузка у каждого метода своя
type Payload = Record<string, any>;
const calls: { method: string; payload: Payload }[] = [];
const previews: string[] = [];
let messageId = 1000;
let updateId = 1;

const bot = createBot({
  token: "1:TEST",
  appUrl: "https://wishes.test",
  botInfo: { id: 1, is_bot: true, first_name: "Wish", username: "wish_test_bot", can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false, has_topics_enabled: false, allows_users_to_create_topics: false } as never,
  now: () => new Date("2026-12-29T10:00:00Z"),
  preview: async (url) => {
    previews.push(url);
    return url.includes("broken") ? null : { title: "Гитара Fender", description: "Шесть струн", image: "https://cdn.shop.test/g.jpg", price: 27990 };
  },
});
// вместо Telegram: записываем вызовы и отвечаем так, как ответил бы сервер
bot.api.config.use(async (_prev, method, payload) => {
  calls.push({ method, payload: payload as Payload });
  const result = method === "sendMessage" ? { message_id: ++messageId, date: 0, chat: { id: 1, type: "private" } } : true;
  return { ok: true, result } as never;
});

// у каждого прогона свои пользователи, чтобы тесты не зависели от порядка
const uid = (n: number) => 9_000_000 + n;
const user = (n: number, name: string) => ({ id: uid(n), is_bot: false, first_name: name });
const A = user(1, "Аня"), M = user(2, "Миша"), L = user(3, "Лёва"), X = user(4, "Чужой");

async function say(from: ReturnType<typeof user>, text: string, extra: Record<string, unknown> = {}, chatType = "private") {
  const entities: unknown[] = [];
  if (text.startsWith("/")) entities.push({ type: "bot_command", offset: 0, length: text.split(" ")[0].length });
  const url = text.match(/https?:\/\/\S+/);
  if (url) entities.push({ type: "url", offset: url.index, length: url[0].length });
  await bot.handleUpdate({
    update_id: updateId++,
    message: { message_id: ++messageId, date: 0, chat: { id: chatType === "private" ? from.id : -100, type: chatType, first_name: from.first_name }, from, text, entities, ...extra },
  } as never);
}
async function photo(from: ReturnType<typeof user>, extra: Record<string, unknown> = {}) {
  await bot.handleUpdate({
    update_id: updateId++,
    message: {
      message_id: ++messageId, date: 0, chat: { id: from.id, type: "private", first_name: from.first_name }, from,
      photo: [{ file_id: "small", file_unique_id: "s", width: 90, height: 90 }, { file_id: "medium", file_unique_id: "m", width: 1280, height: 960 }, { file_id: "huge", file_unique_id: "h", width: 2560, height: 1920 }],
      ...extra,
    },
  } as never);
}
async function press(from: ReturnType<typeof user>, data: string) {
  await bot.handleUpdate({
    update_id: updateId++,
    callback_query: { id: String(updateId), from, chat_instance: "x", data, message: { message_id: messageId, date: 0, chat: { id: from.id, type: "private", first_name: from.first_name }, text: "…" } },
  } as never);
}
const sent = () => calls.filter((c) => c.method === "sendMessage").map((c) => c.payload.text as string);
const lastText = () => sent().at(-1) ?? "";
/** Подписи кнопок под последним сообщением бота, по строкам. */
const labels = () => (calls.at(-1)!.payload.reply_markup.inline_keyboard as { text: string }[][]).map((row) => row.map((b) => b.text));
const answered = () => calls.filter((c) => c.method === "answerCallbackQuery").at(-1)?.payload.text as string | undefined;
const member = async (u: { id: number }) => (await sql`select * from members where telegram_id = ${u.id}`)[0];
const wishes = async (u: { id: number }) => sql`select w.*, w.due_date::text as due from wishes w join members m on m.id = w.created_by where m.telegram_id = ${u.id} order by w.created_at`;

beforeEach(() => { calls.length = 0; previews.length = 0; });
afterAll(() => sql.end());

describe("семья и приглашения", () => {
  it("незнакомцу предлагает создать семью и не принимает желания", async () => {
    await say(A, "Хочу велосипед");
    expect(lastText()).toContain("Сначала нужна семья");
    expect(await member(A)).toBeUndefined();

    await say(A, "/start");
    expect(calls.at(-1)!.payload.reply_markup.inline_keyboard[0][0].callback_data).toBe("newfam");
  });

  it("создаёт семью, повторное нажатие ничего не ломает", async () => {
    await press(A, "newfam");
    await press(A, "newfam");
    const a = await member(A);
    expect(a).toMatchObject({ name: "Аня", role: "admin" });
    expect(await sql`select 1 from members where telegram_id = ${A.id}`).toHaveLength(1);
    expect(answered()).toBe("Вы уже в семье.");
  });

  it("приглашение одноразовое и вводит в ту же семью с нужной ролью", async () => {
    await say(A, "/invite");
    await press(A, "inv:child");
    const link = lastText().match(/https:\/\/t\.me\/wish_test_bot\?start=(inv_[\w-]+)/)!;
    expect(link[1].length).toBeLessThanOrEqual(64);

    await say(L, `/start ${link[1]}`);
    expect(lastText()).toContain("Добро пожаловать в семью «Семья Аня»");
    expect(await member(L)).toMatchObject({ role: "child", family_id: (await member(A)).family_id });
    expect((await member(L)).color).not.toBe((await member(A)).color);

    await say(X, `/start ${link[1]}`);
    expect(lastText()).toContain("уже использовано");
    expect(await member(X)).toBeUndefined();

    await say(X, "/start inv_вообще-не-токен");
    expect(await member(X)).toBeUndefined();
  });

  it("ребёнок приглашать не может, даже нажав чужую кнопку", async () => {
    await say(L, "/invite");
    expect(lastText()).toContain("могут взрослые");
    const before = await sql`select count(*)::int from invites`;
    await press(L, "inv:adult");
    expect(await sql`select count(*)::int from invites`).toEqual(before);
  });

  it("тот, кто уже в семье, не может перейти в другую по приглашению", async () => {
    await press(X, "newfam");
    await say(A, "/invite");
    await press(A, "inv:adult");
    const token = lastText().match(/start=(inv_[\w-]+)/)![1];
    await say(X, `/start ${token}`);
    expect(lastText()).toContain("Вы уже в семье");
    expect((await member(X)).family_id).not.toBe((await member(A)).family_id);
    await say(M, `/start ${token}`); // приглашение не сгорело
    expect((await member(M)).family_id).toBe((await member(A)).family_id);
  });
});

describe("вход", () => {
  it("/login выдаёт одноразовую ссылку на 10 минут, в базе только хеш", async () => {
    await say(M, "/login");
    const token = lastText().match(/https:\/\/wishes\.test\/auth\/([\w-]+)/)![1];
    expect(calls.at(-1)!.payload.link_preview_options).toEqual({ is_disabled: true });
    const [row] = await sql`select member_id, used_at, extract(epoch from expires_at - now())::int as ttl from login_tokens where token_hash = ${hashToken(token)}`;
    expect(row).toMatchObject({ member_id: (await member(M)).id, used_at: null });
    expect(row.ttl).toBeGreaterThan(500);
    expect(row.ttl).toBeLessThanOrEqual(600);
  });

  it("в группе бот молчит", async () => {
    await say(M, "/login", {}, "supergroup");
    await say(M, "Хочу в отпуск", {}, "group");
    expect(calls).toHaveLength(0);
  });
});

describe("желания", () => {
  it("текст становится желанием, кнопки меняют дату, вид и владельца", async () => {
    await say(M, "/birthday 03.05");
    await say(M, "Новый шлем\nразмер L, матовый");
    const [w] = await wishes(M);
    expect(w).toMatchObject({ title: "Новый шлем", description: "размер L, матовый", kind: "thing", owner_id: (await member(M)).id, tg_message_id: String(messageId) });
    expect(lastText()).toContain("Добавил на доску: «Новый шлем»");
    expect(lastText()).toContain("Когда: без даты\nДля кого: для меня\nЧто это: вещь");
    expect(labels()).toEqual([["✓ Без даты", "К Новому году", "Ко дню рождения"], ["✓ Для меня", "Для всей семьи"], ["✓ Вещь", "Впечатление"], ["🖼 Добавить фото", "🗑 Удалить"], ["Открыть доску"]]);

    await press(M, `due:${w.id}:bday`);
    expect((await wishes(M))[0].due).toBe("2027-05-03");
    await press(M, `due:${w.id}:ny`);
    expect((await wishes(M))[0].due).toBe("2026-12-31");
    await press(M, `kind:${w.id}:experience`);
    await press(M, `own:${w.id}:fam`);
    expect((await wishes(M))[0]).toMatchObject({ kind: "experience", owner_id: null });
    expect(calls.at(-1)).toMatchObject({ method: "editMessageText" });
    expect(calls.at(-1)!.payload.text).toContain("Когда: к 31 дек 2026\nДля кого: для всей семьи\nЧто это: впечатление");
    expect(labels().slice(0, 3)).toEqual([["Без даты", "✓ К Новому году", "Ко дню рождения"], ["Для меня", "✓ Для всей семьи"], ["Вещь", "✓ Впечатление"]]);
    // повторное нажатие выбранного ничего не ломает
    await press(M, `own:${w.id}:fam`);
    expect((await wishes(M))[0].owner_id).toBeNull();
  });

  it("чужое желание кнопками не изменить", async () => {
    const [w] = await wishes(M);
    await press(A, `del:${w.id}`);
    await press(X, `due:${w.id}:none`);
    expect(answered()).toContain("нельзя изменить");
    expect((await wishes(M))[0]).toMatchObject({ status: "active", due: "2026-12-31" });
  });

  it("ссылка: берёт данные страницы, а слова рядом со ссылкой важнее её заголовка", async () => {
    await say(A, "https://www.shop.test/guitar?id=1");
    await say(A, "Вот эту хочу https://shop.test/broken");
    const [g, b] = await wishes(A);
    expect(previews).toEqual(["https://www.shop.test/guitar?id=1", "https://shop.test/broken"]);
    expect(g).toMatchObject({ title: "Гитара Fender", site: "shop.test", url: "https://www.shop.test/guitar?id=1", image_path: "https://cdn.shop.test/g.jpg", price: "27990.00" });
    expect(b).toMatchObject({ title: "Вот эту хочу", site: "shop.test", image_path: null, price: null });
  });

  it("одно число рядом со ссылкой становится ценой, а название берётся со страницы", async () => {
    await say(M, "19.02 https://www.shop.test/guitar?id=2");
    const w = (await wishes(M)).at(-1)!;
    expect(w).toMatchObject({ title: "Гитара Fender", price: "19.02" });
  });

  it("ссылки с опасной схемой не сохраняются как ссылки", async () => {
    await say(L, "смотри", { entities: [{ type: "text_link", offset: 0, length: 6, url: "javascript:alert(1)" }] });
    const [w] = await wishes(L);
    expect(w).toMatchObject({ title: "смотри", url: null });
    expect(previews).toHaveLength(0);
  });

  it("фото: с подписью — новое желание, ответом — к выбранному, без подписи — к последнему", async () => {
    await photo(L, { caption: "Лего-замок" });
    const [, lego] = await wishes(L);
    expect(lego).toMatchObject({ title: "Лего-замок", image_path: "tg:medium" });
    expect(imageSrc(lego.id, lego.image_path)).toMatch(new RegExp(`^/img/${lego.id}\\?v=\\w+$`));

    const first = (await wishes(L))[0];
    await photo(L, { reply_to_message: { message_id: Number(first.tg_message_id), date: 0, chat: { id: L.id, type: "private" } } });
    expect((await wishes(L))[0].image_path).toBe("tg:medium");
    expect(lastText()).toContain("«смотри»");

    await say(L, "Самокат");
    await photo(L);
    expect((await wishes(L))[2]).toMatchObject({ title: "Самокат", image_path: "tg:medium" });
  });

  it("фото без подписи, когда прикреплять не к чему, ничего не создаёт", async () => {
    await sql`update wishes set created_at = now() - interval '1 hour' where created_by = ${(await member(X)).id}`;
    await photo(X);
    expect(lastText()).toContain("Добавьте подпись");
    expect(await wishes(X)).toHaveLength(0);
  });

  it("удаление убирает желание из списков", async () => {
    const [w] = await wishes(A);
    await press(A, `del:${w.id}`);
    expect((await wishes(A))[0].status).toBe("archived");
    expect(calls.at(-1)!.payload.text).toContain("Удалено");
  });

  it("кнопки старых сообщений без значения по-прежнему переключают", async () => {
    await say(L, "Самокат");
    const w = (await wishes(L)).at(-1)!;
    await press(L, `kind:${w.id}`);
    await press(L, `own:${w.id}`);
    expect((await wishes(L)).at(-1)).toMatchObject({ kind: "experience", owner_id: null });
    await press(L, `own:${w.id}`);
    await press(L, `due:${w.id}:bday`);
    expect(calls.at(-1)!.payload.text).toContain("укажите день рождения");
    expect((await wishes(L)).at(-1)).toMatchObject({ owner_id: (await member(L)).id, due: null });
  });

  it("«Добавить фото» просит фото ответом, и оно попадает к этому желанию", async () => {
    await say(L, "Конструктор");
    await say(L, "Мяч");
    const all = await wishes(L);
    const target = all.find((x) => x.title === "Конструктор")!;
    await press(L, `pic:${target.id}`);
    expect(calls.at(-1)!.payload).toMatchObject({ text: "Пришлите фото для «Конструктор».", reply_markup: { force_reply: true } });
    await photo(L, { reply_to_message: { message_id: messageId } });
    const after = await wishes(L);
    expect(after.find((x) => x.title === "Конструктор")!.image_path).toBe("tg:medium");
    expect(after.find((x) => x.title === "Мяч")!.image_path).toBeNull();
  });

  it("меню: как добавить, мои желания, приглашение; текст кнопки не становится желанием", async () => {
    const before = (await wishes(L)).length;
    await say(L, MENU.add);
    expect(lastText()).toContain("ссылку на товар");
    expect(calls.at(-1)!.payload.reply_markup.keyboard[0].map((b: { text: string }) => b.text)).toEqual([MENU.add, MENU.list]);
    await say(L, MENU.list);
    expect(lastText()).toMatch(/^Ваши желания \(\d+\):/);
    expect(lastText()).toContain("• Конструктор");
    await say(L, MENU.help);
    expect(lastText()).toContain("/login");
    await say(L, MENU.invite);
    expect(lastText()).toBe("Приглашать в семью могут взрослые.");
    await say(L, "/add");
    expect(lastText()).toContain("ссылку на товар");
    expect((await wishes(L)).length).toBe(before);
  });
});

describe("nextOccurrence", () => {
  it("находит ближайшую дату", () => {
    expect(nextOccurrence("05-03", "2026-12-29")).toBe("2027-05-03");
    expect(nextOccurrence("12-29", "2026-12-29")).toBe("2026-12-29");
    expect(nextOccurrence("12-31", "2026-12-29")).toBe("2026-12-31");
    expect(nextOccurrence("02-29", "2026-12-29")).toBe("2027-02-28");
    expect(nextOccurrence("02-29", "2027-12-29")).toBe("2028-02-29");
  });

  it("язык: выбирается в боте, меняет ответы бота и язык приложения", async () => {
    expect((await getMember((await member(M)).id))!.lang).toBe("ru");
    await say(M, "/lang");
    expect(labels()).toEqual([["Русский", "English"]]);
    await press(M, "lang:en");
    expect(calls.find((c) => c.method === "sendMessage" && String(c.payload.text).startsWith("Language: English"))!.payload.reply_markup.keyboard[0].map((b: { text: string }) => b.text)).toEqual(["➕ Add a wish", "📋 My wishes"]);
    expect(calls.at(-1)).toMatchObject({ method: "setChatMenuButton", payload: { menu_button: { text: "Board" } } });
    expect((await getMember((await member(M)).id))!.lang).toBe("en");

    await say(M, "A warm blanket");
    expect(lastText()).toContain("✅ Added to the board: “A warm blanket”");
    expect(lastText()).toContain("When: no date\nFor: me\nType: item");
    expect(labels()[0]).toEqual(["✓ No date", "By New Year", "By my birthday"]);
    // кнопки старой русской клавиатуры продолжают работать после смены языка
    await say(M, MENU.list);
    expect(lastText()).toMatch(/^Your wishes \(\d+\):/);
    await say(M, "📋 My wishes");
    expect(lastText()).toMatch(/^Your wishes/);

    await press(M, "lang:ru");
    await say(M, MENU.add);
    expect(lastText()).toContain("ссылку на товар");
  });

  it("новичок с английским Telegram получает английский сразу", async () => {
    const E = { ...user(7, "Emma"), language_code: "en" };
    await say(E, "/start");
    expect(lastText()).toContain("This is a family wishlist");
    await press(E, "newfam");
    expect(lastText()).toContain("“Emma's family” is created");
    expect(await member(E)).toMatchObject({ lang: "en" });
    await say(E, "Hat");
    expect(lastText()).toContain("Added to the board");
  });

});
