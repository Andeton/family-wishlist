import { lookup as dnsLookup } from "node:dns";
import { isIP, type LookupFunction } from "node:net";
import { Agent, type Dispatcher, fetch } from "undici";

export type LinkPreview = { title: string | null; description: string | null; image: string | null; price: number | null };

/** Адреса, куда серверу ходить нельзя: свой хост, локальная сеть, служебные диапазоны облака. */
export function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || // CGNAT
      (a === 169 && b === 254) || // link-local, метаданные облака
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0)) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    // пропускаем только глобальные адреса 2000::/3, кроме встроенных IPv4 (6to4, Teredo, NAT64 лежит вне 2000::/3)
    if (!/^[23]/.test(s) || s.startsWith("2002:") || s.startsWith("2001:0:") || s.startsWith("2001:db8:")) return true;
    return false;
  }
  return true;
}

/** Проверка адреса до запроса: только http(s), обычные порты, не IP-литерал из закрытых диапазонов. */
export function publicUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) ? isPrivateIp(host) : !host.includes(".") || /\.(local|internal|localhost)$/i.test(host)) return null;
  return u;
}

// Соединение открывается только с тем адресом, который прошёл проверку: подмена DNS между
// проверкой и запросом не сработает.
export const guardedLookup: LookupFunction = (hostname, options, cb) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err, "", 0);
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
      return cb(Object.assign(new Error("blocked address"), { code: "EBLOCKED" }), "", 0);
    }
    if (options.all) cb(null, addrs);
    else cb(null, addrs[0].address, addrs[0].family);
  });
};
export const MAX_BYTES = 3 * 1024 * 1024;

const guardedAgent = new Agent({ connect: { lookup: guardedLookup } });

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", laquo: "«", raquo: "»", mdash: "—", ndash: "–" };
const decode = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();

/** «1,299.00», «1 299,50», «19.02» → число. Запятая перед тремя цифрами в конце считается разделителем тысяч. */
export function parsePrice(raw: string): number | null {
  let s = raw.replace(/[^\d.,]/g, "");
  const dot = s.lastIndexOf("."), comma = s.lastIndexOf(",");
  if (dot >= 0 && comma >= 0) s = dot > comma ? s.replace(/,/g, "") : s.replace(/\./g, "").replace(",", ".");
  else if (comma >= 0) s = /,\d{3}$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  const n = s ? Number(s) : NaN;
  return Number.isFinite(n) && n > 0 && n < 1e9 ? n : null;
}

/** Достаёт название, описание, картинку и цену из разметки страницы (Open Graph, JSON-LD, <title>, разметка Amazon). */
export function parseMeta(html: string, base: string): LinkPreview {
  const meta = new Map<string, string>();
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = tag.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const val = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (key && val && !meta.has(key)) meta.set(key, decode(val[1] ?? val[2] ?? ""));
  }
  const pick = (...keys: string[]) => keys.map((k) => meta.get(k)).find((v) => v) ?? null;

  // первое совпадение из списка; в JSON косая черта бывает экранирована
  const first = (...res: RegExp[]) => {
    for (const re of res) {
      const m = html.match(re)?.[1];
      if (m) return decode(m.replace(/\\\//g, "/"));
    }
    return null;
  };

  const title = (
    pick("og:title", "twitter:title") ??
    first(/<span\b[^>]*\bid=["']productTitle["'][^>]*>([^<]{1,400})</i, /<title[^>]*>([^<]{1,300})<\/title>/i)
  )?.replace(/^Amazon\.[a-z.]+\s*:\s*/i, "") ?? null;
  // у магазинов без Open Graph (Amazon) картинка товара лежит в JSON-LD или в данных галереи
  let image =
    pick("og:image:secure_url", "og:image", "twitter:image") ??
    first(
      /<link\b[^>]*\brel=["']image_src["'][^>]*\bhref=["']([^"']+)["']/i,
      /"image"\s*:\s*\[?\s*"(https:[^"]+)"/,
      /\bdata-old-hires=["'](https:[^"']+)["']/i,
      /"hiRes"\s*:\s*"(https:[^"]+)"/,
      /\bid=["']landingImage["'][^>]*\bsrc=["'](https:[^"']+)["']/i,
      /"large"\s*:\s*"(https:[^"]+\.(?:jpe?g|png|webp)[^"]*)"/i,
    );
  if (image) {
    try {
      const u = new URL(image, base);
      image = u.protocol === "https:" && publicUrl(u.toString()) ? u.toString() : null;
    } catch {
      image = null;
    }
  }
  const rawPrice =
    pick("product:price:amount", "og:price:amount", "price") ??
    first(
      /"priceAmount"\s*:\s*"?(\d[\d.,]*)/,
      /"price"\s*:\s*"?(\d[\d\s.,]*)"?/,
      /class=["']a-offscreen["'][^>]*>\s*(?:US)?\$\s*(\d[\d,]*\.\d{2})\s*</,
    );

  return {
    title: title ? title.slice(0, 200) : null,
    description: pick("og:description", "description")?.slice(0, 500) ?? null,
    image: image && image.length <= 2000 ? image : null,
    price: rawPrice ? parsePrice(rawPrice) : null,
  };
}

/** Загружает страницу по ссылке пользователя и возвращает её описание. Любая ошибка — null. */
export async function fetchPreview(
  raw: string,
  timeoutMs = 6000,
  // для тестов: без подмены используются проверка адреса и защищённое соединение
  { check = publicUrl, dispatcher = guardedAgent }: { check?: (u: string) => URL | null; dispatcher?: Dispatcher } = {},
): Promise<LinkPreview | null> {
  const signal = AbortSignal.timeout(timeoutMs);
  let url = check(raw);
  try {
    for (let hop = 0; url && hop < 4; hop++) {
      const res = await fetch(url, {
        dispatcher,
        redirect: "manual",
        signal,
        headers: { "user-agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)", accept: "text/html", "accept-language": "en-US,en;q=0.9,ru;q=0.8" },
      });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get("location");
        await res.body?.cancel();
        url = next ? check(new URL(next, url).toString()) : null;
        continue;
      }
      if (!res.ok || !res.body || !(res.headers.get("content-type") ?? "").includes("html")) {
        await res.body?.cancel();
        return null;
      }
      // обычно метаданные лежат в начале, но у больших магазинов картинка и цена встречаются после 1 МБ
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of res.body) {
        chunks.push(chunk as Uint8Array);
        size += (chunk as Uint8Array).length;
        if (size > MAX_BYTES) break;
      }
      return parseMeta(Buffer.concat(chunks).toString("utf8"), url.toString());
    }
  } catch {
    // сайт недоступен, блокирует роботов или адрес закрыт
  }
  return null;
}
