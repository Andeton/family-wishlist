import { Bot, type Context, InlineKeyboard, Keyboard } from "grammy";
import { db } from "./db";
import { fmtDate, money, safeUrl } from "./format";
import { fetchPreview, parsePrice, type LinkPreview } from "./link-preview";
import { hashToken, newToken } from "./tokens";

export type BotDeps = {
  token: string;
  appUrl: string;
  /** Подменяется в тестах, чтобы не ходить в сеть. */
  preview?: (url: string) => Promise<LinkPreview | null>;
  botInfo?: NonNullable<ConstructorParameters<typeof Bot>[1]>["botInfo"];
  now?: () => Date;
};

type Me = { id: string; family_id: string; name: string; role: "admin" | "adult" | "child"; birthday: string | null; family_name: string };
type WishRow = { id: string; owner_id: string | null; kind: "thing" | "experience" | "goal"; title: string; site: string | null; price: string | null; due: string | null; image_path: string | null };

const COLORS = ["#f2957c", "#7fb6ee", "#c2a3ee", "#8fd6a8", "#e8a0c8", "#9ad4d6", "#d9b38c"];
const KIND = { thing: "Вещь", experience: "Впечатление", goal: "Цель" };
// Кнопки постоянного меню под полем ввода. Их текст приходит обычным сообщением.
export const MENU = { add: "➕ Добавить желание", list: "📋 Мои желания", board: "🖼 Открыть доску", invite: "👪 Пригласить в семью", help: "❓ Как это работает" };
const HOW_TO_ADD = [
  "Пришлите одним сообщением то, чего хочется:",
  "",
  "🔗 ссылку на товар — сам возьму название, картинку и цену",
  "✏️ просто текст — например «Тёплый плед»",
  "📷 фото с подписью",
  "",
  "Цену можно дописать числом рядом со ссылкой: «19.99 https://…».",
  "После этого кнопками под ответом можно выбрать дату и для кого желание.",
].join("\n");
const HELP = [
  HOW_TO_ADD,
  "",
  "Родные видят ваш список и могут втайне отметить, что подарят. Вы этого не увидите — будет сюрприз.",
  "",
  "/add — как добавить желание",
  "/list — мои желания",
  "/login — ссылка для входа в браузере",
  "/invite — пригласить в семью",
  "/birthday 14.02 — указать день рождения",
].join("\n");

async function findMember(telegramId: number): Promise<Me | null> {
  const rows = await db()`
    select m.id, m.family_id, m.name, m.role, m.birthday::text, f.name as family_name
      from members m join families f on f.id = m.family_id where m.telegram_id = ${telegramId}`;
  return (rows[0] as Me | undefined) ?? null;
}

/** Ближайшая дата с тем же днём и месяцем, начиная с сегодняшнего дня. */
export function nextOccurrence(monthDay: string, today: string) {
  const year = +today.slice(0, 4);
  const d = (y: number) => {
    // 29 февраля в невисокосный год переносим на 28-е
    const s = `${y}-${monthDay}`;
    return monthDay === "02-29" && new Date(`${s}T00:00:00Z`).getUTCMonth() !== 1 ? `${y}-02-28` : s;
  };
  return d(year) >= today ? d(year) : d(year + 1);
}

export function createBot({ token, appUrl, preview = fetchPreview, botInfo, now = () => new Date() }: BotDeps) {
  const bot = new Bot(token, botInfo ? { botInfo } : undefined);
  const sql = db();
  const base = appUrl.replace(/\/$/, "");
  const today = () => now().toISOString().slice(0, 10);
  const pm = bot.chatType("private"); // в группах бот молчит: желания и ссылки входа личные

  const canOpen = base.startsWith("https://"); // Telegram открывает внутри себя только https

  /** Постоянное меню под полем ввода. */
  const menu = () => {
    const kb = new Keyboard().text(MENU.add).text(MENU.list).row();
    if (canOpen) kb.webApp(MENU.board, base);
    return kb.text(MENU.invite).row().text(MENU.help).resized().persistent();
  };

  const dueDates = (me: Me) => {
    const t = today();
    return { ny: `${t.slice(0, 4)}-12-31`, bday: me.birthday ? nextOccurrence(me.birthday.slice(5), t) : null };
  };

  const describe = (w: WishRow) =>
    [
      `✅ Добавил на доску: «${w.title}»`,
      [w.price ? money(Number(w.price)) : "", w.site ?? ""].filter(Boolean).join(" · "),
      "",
      `Когда: ${w.due ? "к " + fmtDate(w.due) : "без даты"}`,
      `Для кого: ${w.owner_id ? "для меня" : "для всей семьи"}`,
      w.kind === "goal" ? "" : `Что это: ${KIND[w.kind].toLowerCase()}`,
      "",
      "Больше ничего делать не нужно. Кнопками ниже можно уточнить.",
    ].filter((line, i, all) => line || (i > 0 && all[i - 1])).join("\n");

  /** Кнопки под желанием: в каждой строке один вопрос, выбранный ответ отмечен галочкой. */
  const keyboard = (w: WishRow, me: Me) => {
    const d = dueDates(me);
    const on = (yes: boolean, label: string) => (yes ? "✓ " : "") + label;
    const kb = new InlineKeyboard()
      .text(on(!w.due, "Без даты"), `due:${w.id}:none`)
      .text(on(w.due === d.ny, "К Новому году"), `due:${w.id}:ny`)
      .text(on(!!d.bday && w.due === d.bday, "Ко дню рождения"), `due:${w.id}:bday`)
      .row()
      .text(on(!!w.owner_id, "Для меня"), `own:${w.id}:me`)
      .text(on(!w.owner_id, "Для всей семьи"), `own:${w.id}:fam`)
      .row();
    if (w.kind !== "goal") kb.text(on(w.kind === "thing", "Вещь"), `kind:${w.id}:thing`).text(on(w.kind === "experience", "Впечатление"), `kind:${w.id}:experience`).row();
    kb.text(w.image_path ? "🖼 Заменить фото" : "🖼 Добавить фото", `pic:${w.id}`).text("🗑 Удалить", `del:${w.id}`);
    if (canOpen) kb.row().webApp("Открыть доску", base);
    return kb;
  };

  const loadWish = async (id: string, me: Me) =>
    (await sql`select id, owner_id, kind, title, site, price::text, due_date::text as due, image_path
                 from wishes where id = ${id} and created_by = ${me.id} and status = 'active'`)[0] as WishRow | undefined;

  /** Достаёт участника; незнакомцу объясняет, как попасть в семью. */
  async function requireMember(ctx: Context): Promise<Me | null> {
    const me = ctx.from ? await findMember(ctx.from.id) : null;
    if (!me) await ctx.reply("Сначала нужна семья. Нажмите /start, чтобы создать свою, или откройте ссылку-приглашение от родных.");
    return me;
  }

  async function addMember(ctx: Context, familyId: string, role: Me["role"]) {
    const [{ count }] = await sql`select count(*)::int from members where family_id = ${familyId}`;
    const name = (ctx.from!.first_name || "Без имени").slice(0, 60);
    await sql`insert into members (family_id, telegram_id, name, role, color)
              values (${familyId}, ${ctx.from!.id}, ${name}, ${role}, ${COLORS[count % COLORS.length]})`;
  }

  // ---- знакомство, семья, приглашения ----

  pm.command("start", async (ctx) => {
    const me = await findMember(ctx.from.id);
    const payload = ctx.match.trim();

    if (payload.startsWith("inv_")) {
      if (me) return ctx.reply(`Вы уже в семье «${me.family_name}». Состоять можно только в одной.`);
      const joined = await sql.begin(async (tx) => {
        const [inv] = await tx`
          update invites set used_at = now()
           where token_hash = ${hashToken(payload.slice(4))} and used_at is null and expires_at > now()
          returning family_id, role`;
        if (!inv) return null;
        const [{ count }] = await tx`select count(*)::int from members where family_id = ${inv.family_id}`;
        const [m] = await tx`
          insert into members (family_id, telegram_id, name, role, color)
          values (${inv.family_id}, ${ctx.from.id}, ${(ctx.from.first_name || "Без имени").slice(0, 60)}, ${inv.role}, ${COLORS[count % COLORS.length]})
          returning id`;
        await tx`update invites set used_by = ${m.id} where token_hash = ${hashToken(payload.slice(4))}`;
        const [f] = await tx`select name from families where id = ${inv.family_id}`;
        return f.name as string;
      });
      if (!joined) return ctx.reply("Приглашение уже использовано или устарело. Попросите новое.");
      return ctx.reply(`Добро пожаловать в семью «${joined}»!\n\n${HELP}`, { reply_markup: menu() });
    }

    if (me) return ctx.reply(`Вы в семье «${me.family_name}».\n\n${HELP}`, { reply_markup: menu() });
    return ctx.reply(
      "Привет! Это семейный список желаний: каждый пишет, чего хочет, а родные втайне выбирают, что подарить.\n\nЕсли вас пригласили, откройте ссылку-приглашение. Если вы первый, создайте семью.",
      { reply_markup: new InlineKeyboard().text("Создать семью", "newfam") },
    );
  });

  pm.callbackQuery("newfam", async (ctx) => {
    if (await findMember(ctx.from.id)) return ctx.answerCallbackQuery("Вы уже в семье.");
    const name = `Семья ${(ctx.from.first_name || "").slice(0, 60)}`.trim();
    const [f] = await sql`insert into families (name) values (${name}) returning id`;
    await addMember(ctx, f.id, "admin");
    await ctx.answerCallbackQuery();
    await ctx.reply(`Готово, «${name}» создана. Позовите родных кнопкой «${MENU.invite}».\n\n${HELP}`, { reply_markup: menu() });
  });

  const invite = async (ctx: Context) => {
    const me = await requireMember(ctx);
    if (!me) return;
    if (me.role === "child") return ctx.reply("Приглашать в семью могут взрослые.");
    await ctx.reply("Кого приглашаем?", { reply_markup: new InlineKeyboard().text("Взрослого", "inv:adult").text("Ребёнка", "inv:child") });
  };
  pm.command("invite", invite);
  pm.hears(MENU.invite, invite);

  pm.callbackQuery(/^inv:(adult|child)$/, async (ctx) => {
    const me = await findMember(ctx.from.id);
    if (!me || me.role === "child") return ctx.answerCallbackQuery("Приглашать могут взрослые члены семьи.");
    const t = newToken();
    await sql`insert into invites (token_hash, family_id, role, created_by, expires_at)
              values (${hashToken(t)}, ${me.family_id}, ${ctx.match[1]}, ${me.id}, now() + interval '7 days')`;
    await ctx.answerCallbackQuery();
    await ctx.reply(`Перешлите эту ссылку. Она на одного человека и работает 7 дней.\n\nhttps://t.me/${ctx.me.username}?start=inv_${t}`, {
      link_preview_options: { is_disabled: true },
    });
  });

  pm.command("login", async (ctx) => {
    const me = await requireMember(ctx);
    if (!me) return;
    const t = newToken();
    await sql`insert into login_tokens (token_hash, member_id, expires_at) values (${hashToken(t)}, ${me.id}, now() + interval '10 minutes')`;
    await ctx.reply(`Ссылка для входа в браузере. Одноразовая, работает 10 минут. Никому её не пересылайте.\n\n${base}/auth/${t}`, {
      link_preview_options: { is_disabled: true },
    });
  });

  pm.command("birthday", async (ctx) => {
    const me = await requireMember(ctx);
    if (!me) return;
    const m = ctx.match.trim().match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/);
    const iso = m ? `${m[3] ?? "2000"}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
    const d = new Date(iso + "T00:00:00Z");
    if (!m || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) {
      return ctx.reply("Напишите дату так: /birthday 14.02 или /birthday 14.02.1990");
    }
    await sql`update members set birthday = ${iso} where id = ${me.id}`;
    await ctx.reply("Запомнил. Теперь желания можно ставить «ко дню рождения».");
  });

  pm.command("help", (ctx) => ctx.reply(HELP, { reply_markup: menu() }));
  pm.hears(MENU.help, (ctx) => ctx.reply(HELP, { reply_markup: menu() }));

  const howToAdd = (ctx: Context) => ctx.reply(HOW_TO_ADD, { reply_markup: menu() });
  pm.command("add", howToAdd);
  pm.hears(MENU.add, howToAdd);

  const list = async (ctx: Context) => {
    const me = await requireMember(ctx);
    if (!me) return;
    const rows = await sql`select title, price::text, due_date::text as due from wishes
                            where owner_id = ${me.id} and status = 'active' order by created_at desc limit 30`;
    const open = canOpen ? { reply_markup: new InlineKeyboard().webApp("Открыть доску", base) } : {};
    if (!rows.length) return ctx.reply(`У вас пока нет желаний. Нажмите «${MENU.add}».`, open);
    const lines = rows.map((w) => "• " + [w.title, w.price ? money(Number(w.price)) : "", w.due ? "к " + fmtDate(w.due) : ""].filter(Boolean).join(" · "));
    await ctx.reply(`Ваши желания (${rows.length}):\n\n${lines.join("\n")}`, open);
  };
  pm.command("list", list);
  pm.hears(MENU.list, list);
  // кнопка доски без https не открывает приложение: тогда даём ссылку для входа
  pm.hears(MENU.board, (ctx) => ctx.reply(canOpen ? "Нажмите кнопку «Доска» слева от поля ввода или отправьте /login, чтобы открыть в браузере." : "Отправьте /login — пришлю ссылку для входа."));

  // ---- желания ----

  async function saveWish(ctx: Context, me: Me, row: Record<string, unknown>) {
    const [w] = await sql`
      insert into wishes ${sql({ family_id: me.family_id, owner_id: me.id, created_by: me.id, ...row })}
      returning id, owner_id, kind, title, site, price::text, due_date::text as due, image_path`;
    const sent = await ctx.reply(describe(w as WishRow), { reply_markup: keyboard(w as WishRow, me), link_preview_options: { is_disabled: true } });
    // запоминаем ответ бота: фото, присланное ответом на него, прикрепится к этому желанию
    await sql`update wishes set tg_message_id = ${sent.message_id} where id = ${w.id}`;
  }

  pm.on("message:text", async (ctx) => {
    const me = await requireMember(ctx);
    if (!me) return;
    const text = ctx.message.text.trim();
    if (!text || text.startsWith("/")) return ctx.reply("Такой команды нет.\n\n" + HELP, { reply_markup: menu() });

    const entity = ctx.message.entities?.find((e) => e.type === "url" || e.type === "text_link");
    const rawUrl = entity ? (entity.type === "text_link" ? entity.url : ctx.message.text.slice(entity.offset, entity.offset + entity.length)) : null;
    const link = rawUrl ? safeUrl(rawUrl) : null;

    if (!link) {
      const [first, ...rest] = text.split("\n");
      return saveWish(ctx, me, { title: first.slice(0, 200), description: (first.slice(200) + rest.join("\n")).trim().slice(0, 2000) || null });
    }
    // слова рядом со ссылкой важнее заголовка страницы: человек сам назвал желание
    const own = text.replace(rawUrl!, "").replace(/\s+/g, " ").trim();
    // одно число рядом со ссылкой («19.02», «$120») — это цена, а не название
    const ownPrice = /^\$?\s*\d[\d\s.,]*\$?$/.test(own) ? parsePrice(own) : null;
    const p = await preview(link.url).catch(() => null);
    await saveWish(ctx, me, {
      title: (own.length >= 3 && ownPrice === null ? own : p?.title || `Товар с ${link.site}`).slice(0, 200),
      description: p?.description ?? null,
      url: link.url.slice(0, 2000),
      site: link.site.slice(0, 200),
      image_path: p?.image ?? null,
      price: ownPrice ?? p?.price ?? null,
    });
  });

  pm.on("message:photo", async (ctx) => {
    const me = await requireMember(ctx);
    if (!me) return;
    // берём размер до 1280 px: для карточки хватает, а грузится быстро
    const sizes = ctx.message.photo;
    const photo = [...sizes].reverse().find((s) => Math.max(s.width, s.height) <= 1280) ?? sizes[0];
    const image = `tg:${photo.file_id}`;
    const caption = ctx.message.caption?.trim();
    const replyTo = ctx.message.reply_to_message?.message_id;

    if (caption && !replyTo) return saveWish(ctx, me, { title: caption.split("\n")[0].slice(0, 200), image_path: image });

    const [target] = replyTo
      ? await sql`update wishes set image_path = ${image} where created_by = ${me.id} and tg_message_id = ${replyTo} and status = 'active' returning title`
      : await sql`update wishes set image_path = ${image}
                   where id = (select id from wishes where created_by = ${me.id} and status = 'active'
                                  and created_at > now() - interval '15 minutes' order by created_at desc limit 1)
                  returning title`;
    if (target) return ctx.reply(`Картинка добавлена к желанию «${target.title}».`);
    await ctx.reply(replyTo ? "Не нашёл желание, к которому это ответ." : "К чему это фото? Добавьте подпись, и я запишу новое желание.");
  });

  // у старых сообщений кнопки «kind» и «own» без значения: они переключают на противоположное
  pm.callbackQuery(/^(due|kind|own|pic|del):([0-9a-f-]{36})(?::(bday|ny|none|thing|experience|me|fam))?$/, async (ctx) => {
    const [, action, id, arg] = ctx.match;
    const me = await findMember(ctx.from.id);
    const w = me && (await loadWish(id, me));
    if (!me || !w) return ctx.answerCallbackQuery("Это желание уже нельзя изменить.");

    if (action === "del") {
      await sql`update wishes set status = 'archived' where id = ${id}`;
      await ctx.answerCallbackQuery("Удалено");
      return ctx.editMessageText(`Удалено: «${w.title}»`).catch(() => {});
    }
    if (action === "pic") {
      await ctx.answerCallbackQuery();
      // force_reply сам открывает ответ на это сообщение, так фото попадёт к нужному желанию
      const sent = await ctx.reply(`Пришлите фото для «${w.title}».`, { reply_markup: { force_reply: true, input_field_placeholder: "Прикрепите фото" } });
      await sql`update wishes set tg_message_id = ${sent.message_id} where id = ${id}`;
      return;
    }
    if (action === "due") {
      const d = dueDates(me);
      if (arg === "bday" && !d.bday) return ctx.answerCallbackQuery({ text: "Сначала укажите день рождения: отправьте /birthday 14.02", show_alert: true });
      await sql`update wishes set due_date = ${arg === "ny" ? d.ny : arg === "bday" ? d.bday : null} where id = ${id}`;
    }
    if (action === "kind" && w.kind !== "goal") {
      const kind = arg === "thing" || arg === "experience" ? arg : w.kind === "thing" ? "experience" : "thing";
      await sql`update wishes set kind = ${kind} where id = ${id}`;
    }
    if (action === "own") {
      const mine = arg === "me" ? true : arg === "fam" ? false : !w.owner_id;
      // общее желание не бывает сюрпризом, поэтому чужие брони с него снимаем
      if (mine !== !!w.owner_id) {
        await sql.begin(async (tx) => {
          await tx`update wishes set owner_id = ${mine ? me.id : null} where id = ${id}`;
          await tx`delete from reservations where wish_id = ${id}`;
        });
      }
    }
    const fresh = (await loadWish(id, me))!;
    await ctx.answerCallbackQuery("Сохранено");
    await ctx.editMessageText(describe(fresh), { reply_markup: keyboard(fresh, me), link_preview_options: { is_disabled: true } }).catch(() => {});
  });

  pm.on("message", (ctx) => ctx.reply("Я понимаю текст, ссылки и фото.\n\n" + HELP, { reply_markup: menu() }));

  bot.catch((err) => console.error("bot error", err.error));
  return bot;
}
