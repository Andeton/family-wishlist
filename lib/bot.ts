import { Bot, type Context, InlineKeyboard, Keyboard } from "grammy";
import { db } from "./db";
import { botText, help } from "./bot-text";
import { fmtDate, money, safeUrl } from "./format";
import { asLang, guessLang, type Lang, ui } from "./i18n";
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

type Me = { id: string; family_id: string; name: string; role: "admin" | "adult" | "child"; birthday: string | null; family_name: string; lang: Lang };
type WishRow = { id: string; owner_id: string | null; kind: "thing" | "experience" | "goal"; title: string; site: string | null; price: string | null; due: string | null; image_path: string | null };

const COLORS = ["#f2957c", "#7fb6ee", "#c2a3ee", "#8fd6a8", "#e8a0c8", "#9ad4d6", "#d9b38c"];
/** Подписи кнопок меню на русском: по ним же бот узнаёт нажатие. */
export const MENU = botText("ru").menu;
/** Текст кнопки меню на любом из языков: человек мог сменить язык, а клавиатура осталась старой. */
const menuKey = (k: keyof typeof MENU) => [botText("ru").menu[k], botText("en").menu[k]];

async function findMember(telegramId: number): Promise<Me | null> {
  const rows = await db()`
    select m.id, m.family_id, m.name, m.role, m.birthday::text, m.lang, f.name as family_name
      from members m join families f on f.id = m.family_id where m.telegram_id = ${telegramId}`;
  return rows[0] ? ({ ...rows[0], lang: asLang(rows[0].lang) } as Me) : null;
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
  const menu = (lang: Lang) => {
    const M = botText(lang).menu;
    const kb = new Keyboard().text(M.add).text(M.list).row();
    if (canOpen) kb.webApp(M.board, base);
    return kb.text(M.invite).row().text(M.help).text(M.lang).resized().persistent();
  };
  /** Язык того, кто ещё не в семье: по языку его Telegram. */
  const guest = (ctx: Context) => guessLang(ctx.from?.language_code);

  const dueDates = (me: Me) => {
    const t = today();
    return { ny: `${t.slice(0, 4)}-12-31`, bday: me.birthday ? nextOccurrence(me.birthday.slice(5), t) : null };
  };

  const describe = (w: WishRow, lang: Lang) => {
    const B = botText(lang);
    return [
      B.added(w.title),
      [w.price ? money(Number(w.price)) : "", w.site ?? ""].filter(Boolean).join(" · "),
      "",
      B.when + (w.due ? B.by + fmtDate(w.due, lang) : B.noDate),
      B.forWho + (w.owner_id ? B.forMeLow : B.forFamilyLow),
      w.kind === "goal" ? "" : B.whatIs + ui(lang).kind[w.kind].toLowerCase(),
      "",
      B.nothingElse,
    ].filter((line, i, all) => line || (i > 0 && all[i - 1])).join("\n");
  };

  /** Кнопки под желанием: в каждой строке один вопрос, выбранный ответ отмечен галочкой. */
  const keyboard = (w: WishRow, me: Me) => {
    const d = dueDates(me);
    const B = botText(me.lang), K = ui(me.lang).kind;
    const on = (yes: boolean, label: string) => (yes ? "✓ " : "") + label;
    const kb = new InlineKeyboard()
      .text(on(!w.due, B.bNoDate), `due:${w.id}:none`)
      .text(on(w.due === d.ny, B.bNewYear), `due:${w.id}:ny`)
      .text(on(!!d.bday && w.due === d.bday, B.bBirthday), `due:${w.id}:bday`)
      .row()
      .text(on(!!w.owner_id, B.bForMe), `own:${w.id}:me`)
      .text(on(!w.owner_id, B.bForFamily), `own:${w.id}:fam`)
      .row();
    if (w.kind !== "goal") kb.text(on(w.kind === "thing", K.thing), `kind:${w.id}:thing`).text(on(w.kind === "experience", K.experience), `kind:${w.id}:experience`).row();
    kb.text(w.image_path ? B.bReplacePhoto : B.bAddPhoto, `pic:${w.id}`).text(B.bDelete, `del:${w.id}`);
    if (canOpen) kb.row().webApp(B.openBoard, base);
    return kb;
  };

  const loadWish = async (id: string, me: Me) =>
    (await sql`select id, owner_id, kind, title, site, price::text, due_date::text as due, image_path
                 from wishes where id = ${id} and created_by = ${me.id} and status = 'active'`)[0] as WishRow | undefined;

  /** Достаёт участника; незнакомцу объясняет, как попасть в семью. */
  async function requireMember(ctx: Context): Promise<Me | null> {
    const me = ctx.from ? await findMember(ctx.from.id) : null;
    if (!me) await ctx.reply(botText(guest(ctx)).needFamily);
    return me;
  }

  async function addMember(ctx: Context, familyId: string, role: Me["role"]) {
    const [{ count }] = await sql`select count(*)::int from members where family_id = ${familyId}`;
    const lang = guest(ctx);
    const name = (ctx.from!.first_name || botText(lang).noName).slice(0, 60);
    await sql`insert into members (family_id, telegram_id, name, role, color, lang)
              values (${familyId}, ${ctx.from!.id}, ${name}, ${role}, ${COLORS[count % COLORS.length]}, ${lang})`;
  }

  // ---- знакомство, семья, приглашения ----

  pm.command("start", async (ctx) => {
    const me = await findMember(ctx.from.id);
    const payload = ctx.match.trim();
    const lang = me?.lang ?? guest(ctx), B = botText(lang);

    if (payload.startsWith("inv_")) {
      if (me) return ctx.reply(B.alreadyIn(me.family_name));
      const joined = await sql.begin(async (tx) => {
        const [inv] = await tx`
          update invites set used_at = now()
           where token_hash = ${hashToken(payload.slice(4))} and used_at is null and expires_at > now()
          returning family_id, role`;
        if (!inv) return null;
        const [{ count }] = await tx`select count(*)::int from members where family_id = ${inv.family_id}`;
        const [m] = await tx`
          insert into members (family_id, telegram_id, name, role, color, lang)
          values (${inv.family_id}, ${ctx.from.id}, ${(ctx.from.first_name || B.noName).slice(0, 60)}, ${inv.role}, ${COLORS[count % COLORS.length]}, ${lang})
          returning id`;
        await tx`update invites set used_by = ${m.id} where token_hash = ${hashToken(payload.slice(4))}`;
        const [f] = await tx`select name from families where id = ${inv.family_id}`;
        return f.name as string;
      });
      if (!joined) return ctx.reply(B.inviteUsed);
      return ctx.reply(`${B.welcome(joined)}\n\n${help(lang)}`, { reply_markup: menu(lang) });
    }

    if (me) return ctx.reply(`${B.youAreIn(me.family_name)}\n\n${help(lang)}`, { reply_markup: menu(lang) });
    return ctx.reply(B.hello, { reply_markup: new InlineKeyboard().text(B.createFamily, "newfam") });
  });

  pm.callbackQuery("newfam", async (ctx) => {
    const lang = guest(ctx), B = botText(lang);
    if (await findMember(ctx.from.id)) return ctx.answerCallbackQuery(B.alreadyInShort);
    const name = B.familyName((ctx.from.first_name || "").slice(0, 60));
    const [f] = await sql`insert into families (name) values (${name}) returning id`;
    await addMember(ctx, f.id, "admin");
    await ctx.answerCallbackQuery();
    await ctx.reply(`${B.created(name, B.menu.invite)}\n\n${help(lang)}`, { reply_markup: menu(lang) });
  });

  const invite = async (ctx: Context) => {
    const me = await requireMember(ctx);
    if (!me) return;
    const B = botText(me.lang);
    if (me.role === "child") return ctx.reply(B.onlyAdults);
    await ctx.reply(B.whoInvite, { reply_markup: new InlineKeyboard().text(B.adult, "inv:adult").text(B.child, "inv:child") });
  };
  pm.command("invite", invite);
  pm.hears(menuKey("invite"), invite);

  pm.callbackQuery(/^inv:(adult|child)$/, async (ctx) => {
    const me = await findMember(ctx.from.id);
    if (!me || me.role === "child") return ctx.answerCallbackQuery(botText(me?.lang ?? guest(ctx)).onlyAdultsShort);
    const t = newToken();
    await sql`insert into invites (token_hash, family_id, role, created_by, expires_at)
              values (${hashToken(t)}, ${me.family_id}, ${ctx.match[1]}, ${me.id}, now() + interval '7 days')`;
    await ctx.answerCallbackQuery();
    await ctx.reply(`${botText(me.lang).inviteLink}\n\nhttps://t.me/${ctx.me.username}?start=inv_${t}`, {
      link_preview_options: { is_disabled: true },
    });
  });

  pm.command("login", async (ctx) => {
    const me = await requireMember(ctx);
    if (!me) return;
    const t = newToken();
    await sql`insert into login_tokens (token_hash, member_id, expires_at) values (${hashToken(t)}, ${me.id}, now() + interval '10 minutes')`;
    await ctx.reply(`${botText(me.lang).loginLink}\n\n${base}/auth/${t}`, {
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
      return ctx.reply(botText(me.lang).birthdayFormat);
    }
    await sql`update members set birthday = ${iso} where id = ${me.id}`;
    await ctx.reply(botText(me.lang).birthdaySaved);
  });

  /** Язык собеседника: выбранный в боте, а до вступления в семью — язык его Telegram. */
  const langOf = async (ctx: Context) => (ctx.from && (await findMember(ctx.from.id))?.lang) || guest(ctx);

  const showHelp = async (ctx: Context) => { const lang = await langOf(ctx); await ctx.reply(help(lang), { reply_markup: menu(lang) }); };
  pm.command("help", showHelp);
  pm.hears(menuKey("help"), showHelp);

  const howToAdd = async (ctx: Context) => { const lang = await langOf(ctx); await ctx.reply(botText(lang).howToAdd, { reply_markup: menu(lang) }); };
  pm.command("add", howToAdd);
  pm.hears(menuKey("add"), howToAdd);

  // язык выбирают здесь; он же действует в приложении
  const chooseLang = (ctx: Context) =>
    ctx.reply("Выберите язык · Choose your language", { reply_markup: new InlineKeyboard().text("Русский", "lang:ru").text("English", "lang:en") });
  pm.command(["lang", "language"], chooseLang);
  pm.hears(menuKey("lang"), chooseLang);
  pm.callbackQuery(/^lang:(ru|en)$/, async (ctx) => {
    const lang = asLang(ctx.match[1]);
    const me = await findMember(ctx.from.id);
    if (!me) return ctx.answerCallbackQuery(botText(lang).needFamily);
    await sql`update members set lang = ${lang} where id = ${me.id}`;
    await ctx.answerCallbackQuery();
    await ctx.reply(botText(lang).langSet, { reply_markup: menu(lang) });
    // кнопка слева от поля ввода тоже подписана; если не вышло, останется прежняя
    if (canOpen) await ctx.api.setChatMenuButton({ chat_id: ctx.chat!.id, menu_button: { type: "web_app", text: botText(lang).menuButton, web_app: { url: base } } }).catch(() => {});
  });

  const list = async (ctx: Context) => {
    const me = await requireMember(ctx);
    if (!me) return;
    const rows = await sql`select title, price::text, due_date::text as due from wishes
                            where owner_id = ${me.id} and status = 'active' order by created_at desc limit 30`;
    const B = botText(me.lang);
    const open = canOpen ? { reply_markup: new InlineKeyboard().webApp(B.openBoard, base) } : {};
    if (!rows.length) return ctx.reply(B.emptyList(B.menu.add), open);
    const lines = rows.map((w) => "• " + [w.title, w.price ? money(Number(w.price)) : "", w.due ? B.by + fmtDate(w.due, me.lang) : ""].filter(Boolean).join(" · "));
    await ctx.reply(`${B.yourWishes(rows.length)}\n\n${lines.join("\n")}`, open);
  };
  pm.command("list", list);
  pm.hears(menuKey("list"), list);
  // кнопка доски без https не открывает приложение: тогда даём ссылку для входа
  pm.hears(menuKey("board"), async (ctx) => { const B = botText(await langOf(ctx)); await ctx.reply(canOpen ? B.boardHint : B.loginHint); });

  // ---- желания ----

  async function saveWish(ctx: Context, me: Me, row: Record<string, unknown>) {
    const [w] = await sql`
      insert into wishes ${sql({ family_id: me.family_id, owner_id: me.id, created_by: me.id, ...row })}
      returning id, owner_id, kind, title, site, price::text, due_date::text as due, image_path`;
    const sent = await ctx.reply(describe(w as WishRow, me.lang), { reply_markup: keyboard(w as WishRow, me), link_preview_options: { is_disabled: true } });
    // запоминаем ответ бота: фото, присланное ответом на него, прикрепится к этому желанию
    await sql`update wishes set tg_message_id = ${sent.message_id} where id = ${w.id}`;
  }

  pm.on("message:text", async (ctx) => {
    const me = await requireMember(ctx);
    if (!me) return;
    const text = ctx.message.text.trim();
    if (!text || text.startsWith("/")) return ctx.reply(`${botText(me.lang).noCommand}\n\n${help(me.lang)}`, { reply_markup: menu(me.lang) });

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
      title: (own.length >= 3 && ownPrice === null ? own : p?.title || botText(me.lang).itemFrom(link.site)).slice(0, 200),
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
    const B = botText(me.lang);
    if (target) return ctx.reply(B.picAdded(target.title));
    await ctx.reply(replyTo ? B.picNoTarget : B.picWhat);
  });

  // у старых сообщений кнопки «kind» и «own» без значения: они переключают на противоположное
  pm.callbackQuery(/^(due|kind|own|pic|del):([0-9a-f-]{36})(?::(bday|ny|none|thing|experience|me|fam))?$/, async (ctx) => {
    const [, action, id, arg] = ctx.match;
    const me = await findMember(ctx.from.id);
    const w = me && (await loadWish(id, me));
    const B = botText(me?.lang ?? guest(ctx));
    if (!me || !w) return ctx.answerCallbackQuery(B.cantChange);

    if (action === "del") {
      await sql`update wishes set status = 'archived' where id = ${id}`;
      await ctx.answerCallbackQuery(B.deleted);
      return ctx.editMessageText(B.deletedMsg(w.title)).catch(() => {});
    }
    if (action === "pic") {
      await ctx.answerCallbackQuery();
      // force_reply сам открывает ответ на это сообщение, так фото попадёт к нужному желанию
      const sent = await ctx.reply(B.sendPhoto(w.title), { reply_markup: { force_reply: true, input_field_placeholder: B.photoPlaceholder } });
      await sql`update wishes set tg_message_id = ${sent.message_id} where id = ${id}`;
      return;
    }
    if (action === "due") {
      const d = dueDates(me);
      if (arg === "bday" && !d.bday) return ctx.answerCallbackQuery({ text: B.needBirthday, show_alert: true });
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
    await ctx.answerCallbackQuery(B.saved);
    await ctx.editMessageText(describe(fresh, me.lang), { reply_markup: keyboard(fresh, me), link_preview_options: { is_disabled: true } }).catch(() => {});
  });

  pm.on("message", async (ctx) => { const lang = await langOf(ctx); await ctx.reply(`${botText(lang).unknownMsg}\n\n${help(lang)}`, { reply_markup: menu(lang) }); });

  bot.catch((err) => console.error("bot error", err.error));
  return bot;
}
