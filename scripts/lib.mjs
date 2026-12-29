import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), "..", "supabase", "migrations");

export function connect(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is not set");
  return postgres(url, { prepare: false, max: 1, onnotice: () => {} });
}

export function isLocal(url) {
  return ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
}

/** Сносит схему public и накатывает все миграции заново. Только для локальной и тестовой базы.
    С supabaseLike = true заводит роли anon / authenticated с правами по умолчанию, как в Supabase. */
export async function resetDatabase(url, { supabaseLike = false } = {}) {
  if (!isLocal(url)) throw new Error("resetDatabase работает только с локальной базой");
  const sql = connect(url);
  try {
    await sql.unsafe("drop schema if exists public cascade; create schema public; grant usage on schema public to public;");
    if (supabaseLike) {
      await sql.unsafe(`
        do $$ begin
          if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
          if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
        end $$;
        alter default privileges in schema public grant all on tables to anon, authenticated;
        alter default privileges in schema public grant execute on functions to anon, authenticated;`);
    }
    for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
      await sql.unsafe(readFileSync(join(MIGRATIONS, file), "utf8"));
    }
  } finally {
    await sql.end();
  }
}
