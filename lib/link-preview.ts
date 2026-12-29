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
const guardedAgent = new Agent({ connect: { lookup: guardedLookup } });

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", laquo: "«", raquo: "»", mdash: "—", ndash: "–" };
const decode = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();

/** Достаёт название, описание, картинку и цену из разметки страницы (Open Graph, JSON-LD, <title>). */
export function parseMeta(html: string, base: string): LinkPreview {
  const meta = new Map<string, string>();
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = tag.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const val = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (key && val && !meta.has(key)) meta.set(key, decode(val[1] ?? val[2] ?? ""));
  }
  const pick = (...keys: string[]) => keys.map((k) => meta.get(k)).find((v) => v) ?? null;

  const title = pick("og:title", "twitter:title") ?? (html.match(/<title[^>]*>([^<]{1,300})<\/title>/i)?.[1] ? decode(html.match(/<title[^>]*>([^<]{1,300})<\/title>/i)![1]) : null);
  let image = pick("og:image:secure_url", "og:image", "twitter:image");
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
    html.match(/"price"\s*:\s*"?(\d[\d\s.,]*)"?/)?.[1] ?? null;
  const price = rawPrice ? Number(rawPrice.replace(/\s/g, "").replace(",", ".")) : NaN;

  return {
    title: title ? title.slice(0, 200) : null,
    description: pick("og:description", "description")?.slice(0, 500) ?? null,
    image: image && image.length <= 2000 ? image : null,
    price: Number.isFinite(price) && price > 0 && price < 1e9 ? price : null,
  };
}

/** Загружает страницу по ссылке пользователя и возвращает её описание. Любая ошибка — null. */
export async function fetchPreview(
  raw: string,
  timeoutMs = 4000,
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
        headers: { "user-agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)", accept: "text/html", "accept-language": "ru,en;q=0.8" },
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
      // читаем не больше 512 КБ: метаданные лежат в начале страницы
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of res.body) {
        chunks.push(chunk as Uint8Array);
        size += (chunk as Uint8Array).length;
        if (size > 512 * 1024) break;
      }
      return parseMeta(Buffer.concat(chunks).toString("utf8"), url.toString());
    }
  } catch {
    // сайт недоступен, блокирует роботов или адрес закрыт
  }
  return null;
}
