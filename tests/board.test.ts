import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { getWishes } from "@/lib/data";

const sql = db();
const code = async (p: Promise<unknown>) => p.then(() => "ok", (e: { message: string }) => e.message);
let anya: string, misha: string, stranger: string, wish: string, other: string;

beforeAll(async () => {
  const [fa] = await sql`insert into families (name) values ('Доска A') returning id`;
  const [fb] = await sql`insert into families (name) values ('Доска B') returning id`;
  [{ id: anya }] = await sql`insert into members (family_id, name) values (${fa.id}, 'anya') returning id`;
  [{ id: misha }] = await sql`insert into members (family_id, name) values (${fa.id}, 'misha') returning id`;
  [{ id: stranger }] = await sql`insert into members (family_id, name) values (${fb.id}, 'x') returning id`;
  [{ id: wish }] = await sql`insert into wishes (family_id, owner_id, title) values (${fa.id}, ${anya}, 'лампа') returning id`;
  [{ id: other }] = await sql`insert into wishes (family_id, owner_id, title) values (${fb.id}, ${stranger}, 'чужое') returning id`;
});
afterAll(() => sql.end());

const board = async (viewer: string, id: string) => (await getWishes(viewer)).find((w) => w.id === id)!.board;

describe("раскладка доски", () => {
  it("новое желание стоит в авторасстановке", async () => {
    expect(await board(anya, wish)).toEqual({});
  });

  it("место общее для семьи и своё для широкого и узкого экрана", async () => {
    await sql`select place_wish(${misha}, ${wish}, 'wide', 0.25, 0.5, 0.2)`;
    const b = await board(anya, wish);
    expect(b.wide).toMatchObject({ x: 0.25, y: 0.5, w: 0.2 });
    expect(b.wide!.t).toBeGreaterThan(0);
    expect(b.narrow).toBeUndefined();

    await sql`select place_wish(${anya}, ${wish}, 'narrow', 0.1, 0.1, 0.5)`;
    expect((await board(misha, wish)).wide).toMatchObject({ x: 0.25 });
    expect((await board(misha, wish)).narrow).toMatchObject({ w: 0.5 });
  });

  it("карточка не уезжает за край и не становится нулевой", async () => {
    await sql`select place_wish(${anya}, ${wish}, 'wide', 5, -3, 0)`;
    const { x, y, w } = (await board(anya, wish)).wide!;
    expect(w).toBeCloseTo(0.06);
    expect(x).toBeCloseTo(0.94);
    expect(y).toBe(0);
  });

  it("чужую карточку двигать нельзя, неизвестная раскладка отклоняется", async () => {
    expect(await code(sql`select place_wish(${stranger}, ${wish}, 'wide', 0, 0, 0.2)`)).toBe("not_found");
    expect(await code(sql`select place_wish(${anya}, ${wish}, 'huge', 0, 0, 0.2)`)).toBe("forbidden");
  });

  it("сброс возвращает авторасстановку только своей семье и только одному виду экрана", async () => {
    await sql`select place_wish(${stranger}, ${other}, 'wide', 0.3, 0.3, 0.2)`;
    await sql`select reset_board(${anya}, 'wide')`;
    const b = await board(anya, wish);
    expect(b.wide).toBeUndefined();
    expect(b.narrow).toBeDefined();
    expect((await board(stranger, other)).wide).toBeDefined();
  });
});
