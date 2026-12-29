import { db } from "./db";
import { hash } from "./format";
import { asLang } from "./i18n";
import { asTheme, type GuestLink, type GuestWish, type Member, type Wish } from "./types";

const num = (v: string | null) => (v === null ? null : Number(v));

/** Адрес картинки для браузера. Фото, присланные боту, отдаёт наш маршрут /img. */
export function imageSrc(id: string, path: string | null) {
  if (!path) return null;
  return path.startsWith("tg:") ? `/img/${id}?v=${hash(path).toString(36)}` : path;
}

export async function getMember(id: string): Promise<(Member & { familyId: string; familyName: string }) | null> {
  const rows = await db()`
    select m.id, m.name, m.role, m.color, m.lang, m.theme, m.palette, m.birthday::text, m.family_id, f.name as family_name
      from members m join families f on f.id = m.family_id
     where m.id = ${id}`;
  const r = rows[0];
  return r
    ? { id: r.id, name: r.name, role: r.role, color: r.color, lang: asLang(r.lang), theme: asTheme(r.theme), birthday: r.birthday, palette: r.palette ?? [], familyId: r.family_id, familyName: r.family_name }
    : null;
}

export async function getFamilyMembers(familyId: string): Promise<Member[]> {
  const rows = await db()`
    select id, name, role, color, lang, theme, birthday::text from members
     where family_id = ${familyId} order by created_at, name`;
  return rows.map((r) => ({ id: r.id, name: r.name, role: r.role, color: r.color, lang: asLang(r.lang), theme: asTheme(r.theme), birthday: r.birthday }));
}

/** Все желания семьи глазами зрителя. Что скрыто от него, решает база. */
export async function getWishes(viewerId: string): Promise<Wish[]> {
  const sql = db();
  const [wishes, comments, contributions, boards] = await Promise.all([
    sql`select w.*, w.due_date::text as due, (w.created_at at time zone 'UTC')::date::text as added
          from wishes_for_viewer(${viewerId}) w order by w.created_at`,
    sql`select * from comments_for_viewer(${viewerId})`,
    sql`select * from contributions_for_viewer(${viewerId})`,
    sql`select id, board, color from wishes
         where family_id = (select family_id from members where id = ${viewerId}) and (board <> '{}' or color is not null)`,
  ]);
  const board = new Map(boards.map((b) => [b.id, b.board]));
  const colors = new Map(boards.map((b) => [b.id, b.color as string | null]));
  return wishes.map((w) => ({
    id: w.id,
    board: board.get(w.id) ?? {},
    color: colors.get(w.id) ?? null,
    ownerId: w.owner_id,
    kind: w.kind,
    title: w.title,
    description: w.description,
    url: w.url,
    site: w.site,
    image: imageSrc(w.id, w.image_path),
    price: num(w.price),
    priority: w.priority,
    due: w.due,
    added: w.added,
    done: w.status === "done",
    goal: w.kind === "goal" ? { current: w.goal_current, target: w.goal_target, unit: w.goal_unit ?? "" } : null,
    isMine: w.is_mine,
    secret: w.is_secret,
    reserved: w.reserved,
    reservedBy: w.reserved_by,
    reservedGuest: w.reserved_guest,
    pool: num(w.pool_total),
    contributions: w.is_secret
      ? null
      : contributions.filter((c) => c.wish_id === w.id).map((c) => ({ memberId: c.member_id, amount: Number(c.amount) })),
    comments: w.is_secret
      ? null
      : comments.filter((c) => c.wish_id === w.id).map((c) => ({ id: c.id, authorId: c.author_id, body: c.body })),
    cheers: w.cheers_count,
    iCheer: w.i_cheer,
  }));
}

export async function getGuestLinks(memberId: string): Promise<GuestLink[]> {
  const rows = await db()`
    select id, hide_prices, allow_reserve, expires_at, created_at from guest_links
     where owner_id = ${memberId} and revoked_at is null and (expires_at is null or expires_at > now())
     order by created_at desc`;
  return rows.map((r) => ({
    id: r.id,
    hidePrices: r.hide_prices,
    allowReserve: r.allow_reserve,
    expires: r.expires_at ? (r.expires_at as Date).toISOString().slice(0, 10) : null,
    created: (r.created_at as Date).toISOString().slice(0, 10),
  }));
}

export async function getGuestView(tokenHash: Buffer) {
  const sql = db();
  const links = await sql`
    select l.allow_reserve, l.hide_prices, m.name, m.color, m.lang, m.theme from guest_links l join members m on m.id = l.owner_id
     where l.token_hash = ${tokenHash} and l.revoked_at is null and (l.expires_at is null or l.expires_at > now())`;
  if (!links[0]) return null;
  const rows = await sql`select w.*, w.due_date::text as due from wishes_for_guest(${tokenHash}) w`;
  const wishes: GuestWish[] = rows.map((w) => ({
    id: w.id,
    kind: w.kind,
    title: w.title,
    description: w.description,
    url: w.url,
    site: w.site,
    image: imageSrc(w.id, w.image_path),
    price: num(w.price),
    due: w.due,
    reserved: w.reserved,
    reservedHere: w.reserved_by_this_link,
  }));
  return { owner: { name: links[0].name as string, color: links[0].color as string, lang: asLang(links[0].lang), theme: asTheme(links[0].theme) }, allowReserve: links[0].allow_reserve as boolean, wishes };
}
