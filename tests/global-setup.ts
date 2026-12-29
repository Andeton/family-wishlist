import { resetDatabase } from "../scripts/lib.mjs";

/** Перед тестами пересоздаём тестовую базу и заводим роли anon / authenticated, как в Supabase. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://app:app@127.0.0.1:5432/wishlist_test";
  await resetDatabase(url, { supabaseLike: true });
}
