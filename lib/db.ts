import postgres from "postgres";

// Одно подключение на процесс. prepare: false нужен пулеру Supabase в режиме транзакций.
const g = globalThis as unknown as { __sql?: ReturnType<typeof postgres> };

export function db() {
  if (!g.__sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    g.__sql = postgres(url, { prepare: false, max: 5, idle_timeout: 20, onnotice: () => {} });
  }
  return g.__sql;
}

// Ошибки, которые функции базы бросают намеренно: not_found, forbidden, already_reserved, pool_started.
export function dbErrorCode(e: unknown): string | null {
  const err = e as { code?: string; message?: string };
  return err?.code === "P0001" || err?.code === "P0002" ? (err.message ?? null) : null;
}
