// Демо-семья для локальной разработки: npm run db:seed
// Печатает одноразовые ссылки для входа под каждым членом семьи.
import { createHash, randomBytes } from "node:crypto";
import { connect, isLocal } from "./lib.mjs";

if (!isLocal(process.env.DATABASE_URL ?? "")) throw new Error("Сид рассчитан только на локальную базу");
const sql = connect();
const base = process.env.APP_URL ?? "http://localhost:3000";

const [{ count }] = await sql`select count(*)::int from families`;
if (count > 0) {
  console.error("В базе уже есть семьи. Сначала выполните npm run db:reset.");
  await sql.end();
  process.exit(1);
}

const [family] = await sql`insert into families (name) values ('Демо-семья') returning id`;
const people = {
  anya: ["Аня", "admin", "#f2957c", "1988-02-14"],
  misha: ["Миша", "adult", "#7fb6ee", "1986-05-03"],
  sonya: ["Соня", "child", "#c2a3ee", "2013-01-21"],
  leva: ["Лёва", "child", "#8fd6a8", "2019-03-09"],
};
const id = {};
for (const [key, [name, role, color, birthday]] of Object.entries(people)) {
  const [m] = await sql`insert into members (family_id, name, role, color, birthday)
                        values (${family.id}, ${name}, ${role}, ${color}, ${birthday}) returning id`;
  id[key] = m.id;
}

// o: владелец (fam = общее), res: кто забронировал, pool: взносы, notes: обсуждение, goal: [сделано, всего, единица]
const W = [
  { o: "anya", t: "Теннисная ракетка", d: "Вес до 280 г, ручка второго размера.", img: "racket", price: 11900, site: "sportmaster.ru", added: "2026-11-02", due: "2027-02-14", pr: 3, res: "misha", notes: [["sonya", "Пап, бери с синей обмоткой, она такую смотрела"]] },
  { o: "anya", k: "experience", t: "Курс латте-арта", d: "Два занятия в кофейне рядом с домом.", img: "coffee", price: 6500, added: "2026-12-10", due: "2027-03-08" },
  { o: "anya", k: "goal", t: "Научиться играть на пианино", d: "Одна пьеса целиком к лету.", img: "piano", added: "2026-09-01", due: "2027-06-01", pr: 3, goal: [6, 24, "уроков"], cheers: ["misha", "leva"] },
  { o: "anya", t: "Плёночный фотоаппарат", d: "Дальномерный, можно с рук.", img: "camera", price: 18000, site: "avito.ru", added: "2026-12-20" },
  { o: "anya", t: "Большая монстера в гостиную", added: "2026-12-27", pr: 1 },
  { o: "misha", t: "Мотоцикл с историей", d: "Старый оппозит, чтобы возиться с ним в гараже.", img: "moto", price: 480000, site: "avito.ru", added: "2026-10-15", due: "2027-05-03", pr: 3, pool: { anya: 60000, sonya: 3000 } },
  { o: "misha", k: "goal", t: "Сыграть на саксофоне одну вещь целиком", img: "sax", added: "2026-08-20", due: "2027-08-01", goal: [3, 12, "занятий"], cheers: ["anya"] },
  { o: "misha", t: "Треккинговые ботинки", d: "Размер 44, под летний поход.", img: "boots", price: 21900, site: "sportmaster.ru", added: "2026-12-01", due: "2027-02-23", res: "anya" },
  { o: "misha", t: "Спортивные часы", img: "watch", price: 38000, site: "market.yandex.ru", added: "2026-12-18" },
  { o: "misha", k: "experience", t: "Сходить вдвоём на джазовый концерт", added: "2026-12-22", pr: 1 },
  { o: "sonya", t: "Электрогитара", d: "Первая гитара, цвет любой кроме красного. Комбик уже есть.", img: "guitar", price: 27990, site: "muztorg.ru", added: "2026-11-20", due: "2027-01-21", pr: 3, pool: { anya: 10000, misha: 10000 }, notes: [["misha", "Я доложу остаток, если никто не против"]] },
  { o: "sonya", t: "Ролики", d: "Размер 38, раздвижные не надо.", img: "rollers", price: 8990, site: "lamoda.ru", added: "2026-12-05", due: "2027-01-21", res: "misha" },
  { o: "sonya", t: "Ноутбук для музыки", img: "laptop", price: 89990, site: "dns-shop.ru", added: "2026-12-14" },
  { o: "sonya", t: "Старинное издание Гёте", img: "book", price: 2400, site: "alib.ru", added: "2026-12-24", pr: 1 },
  { o: "sonya", t: "Рюкзак для поездок", img: "backpack", price: 7400, site: "ozon.ru", added: "2026-12-19", pr: 1 },
  { o: "sonya", k: "experience", t: "Поездка в Питер на каникулы", img: "suitcase", added: "2026-12-11", due: "2027-03-27" },
  { o: "leva", t: "Собака. Настоящая", d: "Обещаю гулять сам. Каждый день.", img: "dog", added: "2026-12-02", pr: 3 },
  { o: "leva", t: "Футбольный мяч", d: "Пятый размер.", img: "ball", price: 3490, site: "sportmaster.ru", added: "2026-12-19", due: "2027-03-09", res: "anya" },
  { o: "leva", t: "Воздушный змей", img: "kite", price: 1900, site: "detmir.ru", added: "2026-12-26" },
  { o: "leva", k: "goal", t: "Научиться плавать кролем", added: "2026-11-10", due: "2027-06-01", goal: [3, 10, "занятий"], cheers: ["anya", "sonya"] },
  { o: "leva", t: "Телескоп, чтобы смотреть на Луну", added: "2026-12-15", pr: 1 },
  { o: "fam", k: "experience", t: "Отпуск на Алтае", d: "Две недели в июле: Чемал, Телецкое озеро, один радиальный поход.", img: "plane", price: 320000, added: "2026-10-05", due: "2027-07-15", pr: 3, pool: { anya: 60000, misha: 90000 } },
  { o: "fam", t: "Проектор для киновечеров", price: 54990, site: "dns-shop.ru", added: "2026-12-08", pool: { misha: 15000 } },
  { o: "fam", k: "goal", t: "Пробежать семейный забег 5 км", added: "2026-12-01", due: "2027-04-25", goal: [1, 8, "тренировок"] },
  { o: "leva", t: "Плюшевый медведь", img: "bear", price: 2900, added: "2026-05-20", due: "2026-09-01", pr: 1, done: true },
  { o: "anya", t: "Коврик для йоги", price: 4200, added: "2026-08-12", due: "2026-10-01", pr: 1, done: true },
];

for (const w of W) {
  const owner = w.o === "fam" ? null : id[w.o];
  const [row] = await sql`
    insert into wishes (family_id, owner_id, created_by, kind, title, description, site, url, image_path, price, priority,
                        due_date, status, done_at, goal_current, goal_target, goal_unit, created_at)
    values (${family.id}, ${owner}, ${owner ?? id.anya}, ${w.k ?? "thing"}, ${w.t}, ${w.d ?? null}, ${w.site ?? null},
            ${w.site ? "https://" + w.site : null}, ${w.img ? `/demo/${w.img}.jpg` : null}, ${w.price ?? null}, ${w.pr ?? 2},
            ${w.due ?? null}, ${w.done ? "done" : "active"}, ${w.done ? new Date() : null},
            ${w.goal?.[0] ?? null}, ${w.goal?.[1] ?? null}, ${w.goal?.[2] ?? null}, ${w.added + "T09:00:00Z"})
    returning id`;
  if (w.res) await sql`insert into reservations (wish_id, member_id) values (${row.id}, ${id[w.res]})`;
  for (const [who, amount] of Object.entries(w.pool ?? {})) {
    await sql`insert into contributions (wish_id, member_id, amount) values (${row.id}, ${id[who]}, ${amount})`;
  }
  for (const [who, body] of w.notes ?? []) {
    await sql`insert into comments (wish_id, author_id, body) values (${row.id}, ${id[who]}, ${body})`;
  }
  for (const who of w.cheers ?? []) await sql`insert into cheers (wish_id, member_id) values (${row.id}, ${id[who]})`;
}

console.log(`Создано: семья, ${Object.keys(id).length} человека, ${W.length} желаний.\nСсылки для входа (одноразовые, живут сутки):`);
for (const [key, [name]] of Object.entries(people)) {
  const token = randomBytes(24).toString("base64url");
  await sql`insert into login_tokens (token_hash, member_id, expires_at)
            values (${createHash("sha256").update(token).digest()}, ${id[key]}, now() + interval '1 day')`;
  console.log(`  ${name}: ${base}/auth/${token}`);
}
await sql.end();
