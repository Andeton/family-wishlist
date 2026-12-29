import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { getGuestView, getWishes } from "@/lib/data";
import { hashToken } from "@/lib/tokens";

// Семья: Аня, Миша, Соня. Посторонний живёт в другой семье.
const id: Record<string, string> = {};
const wish: Record<string, string> = {};
const sql = db();

const code = async (p: Promise<unknown>) => p.then(() => "ok", (e: { message: string }) => e.message);
const view = async (viewer: string, w: string) => (await getWishes(id[viewer])).find((x) => x.id === wish[w])!;

beforeAll(async () => {
  const [fa] = await sql`insert into families (name) values ('A') returning id`;
  const [fb] = await sql`insert into families (name) values ('B') returning id`;
  for (const [key, fam] of [["anya", fa], ["misha", fa], ["sonya", fa], ["stranger", fb]] as const) {
    const [m] = await sql`insert into members (family_id, name) values (${fam.id}, ${key}) returning id`;
    id[key] = m.id;
  }
  const add = async (key: string, owner: string | null, extra: Record<string, unknown> = {}) => {
    const row = { family_id: fa.id, owner_id: owner, title: key, price: 10000, ...extra };
    const [w] = await sql`insert into wishes ${sql(row)} returning id`;
    wish[key] = w.id;
  };
  await add("guitar", id.sonya);
  await add("ball", id.sonya, { price: 3000 });
  await add("book", id.sonya);
  await add("lamp", id.sonya);
  await add("piano", id.anya, { kind: "goal", price: null, goal_current: 0, goal_target: 2, goal_unit: "уроков" });
  await add("trip", null, { price: 50000 });
  await add("watch", id.misha);
});

afterAll(() => sql.end());

describe("тайная бронь", () => {
  it("владелец не видит брони, остальные видят, кто дарит", async () => {
    await sql`select reserve_wish(${id.misha}, ${wish.guitar})`;

    const own = await view("sonya", "guitar");
    expect(own).toMatchObject({ secret: true, reserved: null, reservedBy: null, pool: null, comments: null, contributions: null });

    expect(await view("anya", "guitar")).toMatchObject({ secret: false, reserved: true, reservedBy: id.misha });
  });

  it("второй раз забронировать нельзя, своё желание тоже", async () => {
    expect(await code(sql`select reserve_wish(${id.anya}, ${wish.guitar})`)).toBe("already_reserved");
    expect(await code(sql`select reserve_wish(${id.sonya}, ${wish.ball})`)).toBe("forbidden");
    expect(await code(sql`select reserve_wish(${id.anya}, ${wish.trip})`)).toBe("forbidden");
  });

  it("снять бронь может только тот, кто её поставил", async () => {
    await sql`select unreserve_wish(${id.anya}, ${wish.guitar})`;
    expect((await view("anya", "guitar")).reserved).toBe(true);
  });

  it("после исполнения владелец узнаёт, кто подарил", async () => {
    await sql`select reserve_wish(${id.anya}, ${wish.lamp})`;
    expect(await code(sql`select complete_wish(${id.misha}, ${wish.lamp})`)).toBe("forbidden");
    await sql`select complete_wish(${id.sonya}, ${wish.lamp})`;
    expect(await view("sonya", "lamp")).toMatchObject({ done: true, secret: false, reserved: true, reservedBy: id.anya });
  });
});

describe("обсуждение и складчина", () => {
  it("владелец не видит обсуждение и не может в него писать", async () => {
    await sql`select add_comment(${id.misha}, ${wish.ball}, 'берём синий')`;
    expect((await view("anya", "ball")).comments).toHaveLength(1);
    expect((await view("sonya", "ball")).comments).toBeNull();
    expect(await sql`select * from comments_for_viewer(${id.sonya})`).toHaveLength(0);
    expect(await code(sql`select add_comment(${id.sonya}, ${wish.ball}, 'что там?')`)).toBe("forbidden");
  });

  it("взносы скрыты от владельца; бронь и складчина исключают друг друга", async () => {
    await sql`select contribute_to_wish(${id.anya}, ${wish.ball}, 1000)`;
    await sql`select contribute_to_wish(${id.anya}, ${wish.ball}, 500)`;
    expect(await view("misha", "ball")).toMatchObject({ pool: 1500, contributions: [{ memberId: id.anya, amount: 1500 }] });
    expect((await view("sonya", "ball")).pool).toBeNull();
    expect(await sql`select * from contributions_for_viewer(${id.sonya})`).toHaveLength(0);

    expect(await code(sql`select reserve_wish(${id.misha}, ${wish.ball})`)).toBe("pool_started");
    expect(await code(sql`select contribute_to_wish(${id.anya}, ${wish.guitar}, 1000)`)).toBe("already_reserved");
    expect(await code(sql`select contribute_to_wish(${id.sonya}, ${wish.book}, 1000)`)).toBe("forbidden");
  });

  it("в общую копилку семьи скидываться может каждый, и все это видят", async () => {
    await sql`select contribute_to_wish(${id.sonya}, ${wish.trip}, 2000)`;
    expect(await view("sonya", "trip")).toMatchObject({ secret: false, pool: 2000 });
  });
});

describe("цели", () => {
  it("шаги отмечает владелец, не больше цели; болеют остальные", async () => {
    expect(await code(sql`select advance_goal(${id.misha}, ${wish.piano})`)).toBe("forbidden");
    for (let i = 0; i < 3; i++) await sql`select advance_goal(${id.anya}, ${wish.piano})`;
    await sql`select toggle_cheer(${id.misha}, ${wish.piano})`;
    expect(await code(sql`select toggle_cheer(${id.anya}, ${wish.piano})`)).toBe("forbidden");

    expect(await view("anya", "piano")).toMatchObject({ goal: { current: 2, target: 2 }, cheers: 1, iCheer: false, secret: false });
    await sql`select toggle_cheer(${id.misha}, ${wish.piano})`;
    expect((await view("misha", "piano")).cheers).toBe(0);
  });
});

describe("чужая семья", () => {
  it("не видит желаний и не может ничего с ними сделать", async () => {
    expect(await getWishes(id.stranger)).toHaveLength(0);
    expect(await sql`select * from comments_for_viewer(${id.stranger})`).toHaveLength(0);
    expect(await code(sql`select reserve_wish(${id.stranger}, ${wish.book})`)).toBe("not_found");
    expect(await code(sql`select add_comment(${id.stranger}, ${wish.book}, 'привет')`)).toBe("not_found");
    expect(await code(sql`select contribute_to_wish(${id.stranger}, ${wish.trip}, 100)`)).toBe("not_found");
    expect(await code(sql`select archive_wish(${id.stranger}, ${wish.book})`)).toBe("not_found");
  });
});

describe("гостевая ссылка", () => {
  const link = async (token: string, extra: Record<string, unknown> = {}) => {
    const [fam] = await sql`select family_id from members where id = ${id.sonya}`;
    const row = { family_id: fam.family_id, owner_id: id.sonya, token_hash: hashToken(token), ...extra };
    await sql`insert into guest_links ${sql(row)}`;
  };

  it("показывает один список без цен, без целей и без имён дарителей", async () => {
    await link("open");
    const v = (await getGuestView(hashToken("open")))!;
    const titles = v.wishes.map((w) => w.title).sort();
    expect(titles).toEqual(["ball", "book", "guitar"]); // lamp исполнено, чужие и общие не показываем
    expect(v.wishes.every((w) => w.price === null)).toBe(true);
    expect(v.wishes.find((w) => w.title === "guitar")!.reserved).toBe(true); // бронь
    expect(v.wishes.find((w) => w.title === "ball")!.reserved).toBe(true); // идёт складчина
    expect(Object.keys(v.wishes[0])).not.toContain("reservedBy");
  });

  it("гость бронирует свободный подарок, семья видит его имя, владелец нет", async () => {
    await sql`select guest_reserve(${hashToken("open")}, ${wish.book}, 'Бабушка')`;
    expect(await view("anya", "book")).toMatchObject({ reserved: true, reservedBy: null, reservedGuest: "Бабушка" });
    expect((await view("sonya", "book")).reserved).toBeNull();
    expect(await code(sql`select guest_reserve(${hashToken("open")}, ${wish.book}, 'Дед')`)).toBe("already_reserved");
    expect(await code(sql`select guest_reserve(${hashToken("open")}, ${wish.watch}, 'Дед')`)).toBe("not_found");
  });

  it("не работает без верного токена, после отзыва и после срока", async () => {
    await link("revoked", { revoked_at: new Date() });
    await link("expired", { expires_at: new Date(Date.now() - 1000) });
    await link("readonly", { allow_reserve: false, hide_prices: false });

    for (const t of ["nope", "revoked", "expired"]) {
      expect(await getGuestView(hashToken(t))).toBeNull();
      expect(await code(sql`select * from wishes_for_guest(${hashToken(t)})`)).toBe("not_found");
    }
    const ro = (await getGuestView(hashToken("readonly")))!;
    expect(ro.wishes.find((w) => w.title === "guitar")!.price).toBe(10000);
    expect(await code(sql`select guest_reserve(${hashToken("readonly")}, ${wish.guitar}, 'Дед')`)).toBe("forbidden");
  });
});

describe("прямой доступ ключами Supabase", () => {
  it.each(["anon", "authenticated"])("роль %s не читает таблицы и не вызывает функции", async (role) => {
    const attempt = (query: string) =>
      code(sql.begin(async (tx) => { await tx.unsafe(`set local role ${role}`); await tx.unsafe(query); }));
    for (const table of ["wishes", "reservations", "comments", "contributions", "members", "guest_links", "login_tokens"]) {
      expect(await attempt(`select * from ${table}`)).toMatch(/permission denied/);
    }
    expect(await attempt(`select * from wishes_for_viewer('${id.anya}')`)).toMatch(/permission denied/);
    expect(await attempt(`select reserve_wish('${id.anya}', '${wish.watch}')`)).toMatch(/permission denied/);
    expect(await attempt(`insert into wishes (family_id, title) select family_id, 'x' from members limit 1`)).toMatch(/permission denied/);
  });
});
