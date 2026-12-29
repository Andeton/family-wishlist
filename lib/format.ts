import { type Lang, months, ui } from "./i18n";

// Цены в долларах: центы показываем, только когда они есть.
export const money = (n: number) =>
  "$" + n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

export function fmtDate(d: string | null, lang: Lang = "ru") {
  if (!d) return ui(lang).noDate;
  const [y, m, day] = d.split("-");
  return `${+day} ${months(lang)[+m - 1]} ${y}`;
}

export const fmtShort = (d: string | null, lang: Lang = "ru") => (d ? fmtDate(d, lang).slice(0, -5) : "");

export function relDays(d: string | null, today: string, lang: Lang = "ru") {
  if (!d) return "";
  const T = ui(lang);
  const n = Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
  return n < 0 ? T.overdue : n === 0 ? T.today : T.inDays(n);
}

/** Устойчивое число из строки: наклон карточки на доске не меняется между отрисовками. */
export function hash(s: string) {
  let x = 7;
  for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) >>> 0;
  return x;
}

/** Принимаем только http(s)-ссылки; всё остальное (javascript:, data:) отбрасываем. */
export function safeUrl(raw: string): { url: string; site: string } | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : "https://" + s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname.includes(".")) return null;
    return { url: u.toString(), site: u.hostname.replace(/^www\./, "") };
  } catch {
    return null;
  }
}
