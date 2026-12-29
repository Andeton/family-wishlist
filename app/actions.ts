"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { db, dbErrorCode } from "@/lib/db";
import { getMember } from "@/lib/data";
import { safeUrl } from "@/lib/format";
import { endSession, sessionMemberId, startSession } from "@/lib/session";
import { hashToken, newToken } from "@/lib/tokens";
import type { ActionResult } from "@/lib/types";

const MESSAGES: Record<string, string> = {
  not_found: "Желание не найдено.",
  forbidden: "Это действие недоступно.",
  already_reserved: "Подарок уже занят.",
  pool_started: "На этот подарок уже скидываются.",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function viewer() {
  const id = await sessionMemberId();
  const me = id ? await getMember(id) : null;
  if (!me) throw new Error("unauthorized");
  return me;
}

/** Выполняет операцию от имени вошедшего члена семьи и превращает ошибки базы в сообщения. */
async function run(wishId: string | null, fn: (meId: string) => Promise<unknown>): Promise<ActionResult> {
  let me;
  try {
    me = await viewer();
  } catch {
    return { ok: false, error: "Сессия закончилась. Войдите заново." };
  }
  if (wishId !== null && !UUID.test(wishId)) return { ok: false, error: MESSAGES.not_found };
  try {
    await fn(me.id);
  } catch (e) {
    const code = dbErrorCode(e);
    if (!code) throw e;
    return { ok: false, error: MESSAGES[code] ?? MESSAGES.forbidden };
  }
  refresh();
  return { ok: true };
}

export const reserveWish = async (id: string) => run(id, (me) => db()`select reserve_wish(${me}, ${id})`);
export const unreserveWish = async (id: string) => run(id, (me) => db()`select unreserve_wish(${me}, ${id})`);
export const toggleCheer = async (id: string) => run(id, (me) => db()`select toggle_cheer(${me}, ${id})`);
export const advanceGoal = async (id: string) => run(id, (me) => db()`select advance_goal(${me}, ${id})`);
export const completeWish = async (id: string) => run(id, (me) => db()`select complete_wish(${me}, ${id})`);
export const archiveWish = async (id: string) => run(id, (me) => db()`select archive_wish(${me}, ${id})`);

/** Место карточки на доске. Страницу не обновляем: доска уже показывает новое место. */
export async function placeWish(id: string, layout: string, x: number, y: number, w: number): Promise<ActionResult> {
  const meId = await sessionMemberId();
  if (!meId) return { ok: false, error: "Сессия закончилась. Войдите заново." };
  if (!UUID.test(String(id)) || ![x, y, w].every(Number.isFinite)) return { ok: false, error: MESSAGES.forbidden };
  try {
    await db()`select place_wish(${meId}, ${id}, ${String(layout)}, ${x}, ${y}, ${w})`;
  } catch (e) {
    if (!dbErrorCode(e)) throw e;
    return { ok: false, error: MESSAGES.forbidden };
  }
  return { ok: true };
}

export const resetBoard = async (layout: string) => run(null, (me) => db()`select reset_board(${me}, ${String(layout)})`);

export async function contribute(id: string, amount: number) {
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) return { ok: false, error: "Неверная сумма." } as const;
  return run(id, (me) => db()`select contribute_to_wish(${me}, ${id}, ${Math.round(amount)})`);
}

export async function addComment(id: string, body: string) {
  const text = String(body).trim().slice(0, 1000);
  if (!text) return { ok: false, error: "Пустое сообщение." } as const;
  return run(id, (me) => db()`select add_comment(${me}, ${id}, ${text})`);
}

export async function addWish(form: FormData): Promise<ActionResult> {
  const str = (k: string, max: number) => String(form.get(k) ?? "").trim().slice(0, max);
  const title = str("title", 200);
  const kind = str("kind", 20);
  const due = str("due", 10);
  const priceRaw = str("price", 12).replace(/\s/g, "").replace(",", ".");
  const price = priceRaw ? Number(priceRaw) : null;
  const link = str("url", 2000);
  const parsed = link ? safeUrl(link) : null;
  const target = Number(str("target", 4));

  if (!title) return { ok: false, error: "Напишите, чего хочется." };
  if (!["thing", "experience", "goal"].includes(kind)) return { ok: false, error: "Неизвестный вид желания." };
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { ok: false, error: "Неверная дата." };
  if (price !== null && (!Number.isFinite(price) || price < 0 || price > 1e9)) return { ok: false, error: "Неверная цена." };
  if (link && !parsed) return { ok: false, error: "Ссылка должна начинаться с http:// или https://." };
  if (kind === "goal" && !(Number.isInteger(target) && target >= 1 && target <= 365)) {
    return { ok: false, error: "Для цели укажите число шагов от 1 до 365." };
  }

  return run(null, async (meId) => {
    const me = (await getMember(meId))!;
    await db()`
      insert into wishes (family_id, owner_id, created_by, kind, title, description, url, site, price, due_date,
                          goal_current, goal_target, goal_unit)
      values (${me.familyId}, ${form.get("for") === "family" ? null : me.id}, ${me.id}, ${kind}, ${title},
              ${str("description", 2000) || null}, ${parsed?.url ?? null}, ${parsed?.site ?? null},
              ${kind === "goal" ? null : price}, ${due || null},
              ${kind === "goal" ? 0 : null}, ${kind === "goal" ? target : null},
              ${kind === "goal" ? str("unit", 30) || "шагов" : null})`;
  });
}

/** Создаёт гостевую ссылку на свой список. Токен возвращается один раз, в базе остаётся только хеш. */
export async function createGuestLink(days: number, hidePrices: boolean, allowReserve: boolean) {
  const token = newToken();
  const ttl = [7, 30].includes(days) ? days : null;
  const res = await run(null, async (meId) => {
    const me = (await getMember(meId))!;
    await db()`
      insert into guest_links (family_id, owner_id, created_by, token_hash, hide_prices, allow_reserve, expires_at)
      values (${me.familyId}, ${me.id}, ${me.id}, ${hashToken(token)}, ${!!hidePrices}, ${!!allowReserve},
              ${ttl ? new Date(Date.now() + ttl * 864e5) : null})`;
  });
  return res.ok ? ({ ok: true, path: `/g/${token}` } as const) : res;
}

export async function revokeGuestLink(id: string) {
  return run(id, (me) => db()`update guest_links set revoked_at = now() where id = ${id} and owner_id = ${me}`);
}

export async function logout() {
  await endSession();
  redirect("/");
}

/** Вход по одноразовой ссылке от бота. Вызывается кнопкой, а не открытием страницы:
    иначе ссылку «съест» предпросмотр в мессенджере. */
export async function loginWithToken(token: string) {
  const rows = await db()`
    update login_tokens set used_at = now()
     where token_hash = ${hashToken(String(token))} and used_at is null and expires_at > now()
    returning member_id`;
  if (!rows[0]) redirect("/?login=expired");
  await startSession(rows[0].member_id);
  redirect("/");
}

export async function guestReserve(token: string, wishId: string, name: string): Promise<ActionResult> {
  const who = String(name).trim().slice(0, 60);
  if (!who) return { ok: false, error: "Напишите, как вас зовут." };
  if (!UUID.test(wishId)) return { ok: false, error: MESSAGES.not_found };
  try {
    await db()`select guest_reserve(${hashToken(String(token))}, ${wishId}, ${who})`;
  } catch (e) {
    const code = dbErrorCode(e);
    if (!code) throw e;
    return { ok: false, error: code === "not_found" ? "Ссылка больше не работает." : (MESSAGES[code] ?? MESSAGES.forbidden) };
  }
  refresh();
  return { ok: true };
}
