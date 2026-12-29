// Пересоздаёт локальную базу: npm run db:reset
import { resetDatabase } from "./lib.mjs";

await resetDatabase(process.env.DATABASE_URL);
console.log("База пересоздана, миграции применены.");
