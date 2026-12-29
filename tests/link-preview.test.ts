import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Agent } from "undici";
import { fetchPreview, guardedLookup, isPrivateIp, MAX_BYTES, parseMeta, parsePrice, publicUrl } from "@/lib/link-preview";

describe("isPrivateIp", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "2002:7f00:1::", "64:ff9b::7f00:1", "не адрес"])(
    "закрыт %s", (ip) => expect(isPrivateIp(ip)).toBe(true));
  it.each(["8.8.8.8", "93.184.216.34", "172.32.0.1", "100.128.0.1", "2606:4700::1111", "::ffff:8.8.8.8"])(
    "открыт %s", (ip) => expect(isPrivateIp(ip)).toBe(false));
});

describe("publicUrl", () => {
  it.each(["http://127.0.0.1/", "http://localhost/", "http://[::1]/", "http://169.254.169.254/latest/meta-data", "https://10.0.0.5/admin",
    "http://db.internal/", "http://printer.local/", "ftp://example.com/x", "file:///etc/passwd", "https://user:pass@example.com/", "https://example.com:8080/", "http://intranet/", "мусор"])(
    "отклоняет %s", (u) => expect(publicUrl(u)).toBeNull());
  it("пропускает обычные сайты", () => {
    expect(publicUrl("https://www.ozon.ru/product/1")?.hostname).toBe("www.ozon.ru");
    expect(publicUrl("http://example.com:80/")).not.toBeNull();
  });
});

describe("parseMeta", () => {
  it("читает Open Graph и цену", () => {
    const html = `<html><head><title>Запасной</title>
      <meta property="og:title" content="Гитара &laquo;Fender&raquo; &amp; чехол">
      <meta content='Шесть   струн' property='og:description'>
      <meta property="og:image" content="/img/g.jpg"><meta property="product:price:amount" content="27 990,50"></head></html>`;
    expect(parseMeta(html, "https://shop.test/p/1")).toEqual({ title: "Гитара «Fender» & чехол", description: "Шесть струн", image: "https://shop.test/img/g.jpg", price: 27990.5 });
  });
  it("берёт <title> и цену из JSON-LD, когда Open Graph нет", () => {
    const html = `<title> Ролики </title><script type="application/ld+json">{"offers":{"price":"8990"}}</script>`;
    expect(parseMeta(html, "https://shop.test/")).toMatchObject({ title: "Ролики", price: 8990, image: null });
  });
  it("не принимает картинку по http, с внутреннего адреса или с опасной схемой", () => {
    for (const src of ["http://shop.test/a.jpg", "https://192.168.0.1/a.jpg", "javascript:alert(1)", "data:image/png;base64,AAAA"]) {
      expect(parseMeta(`<meta property="og:image" content="${src}">`, "https://shop.test/").image).toBeNull();
    }
  });
});

describe("страницы без Open Graph (Amazon)", () => {
  const page = `<title>Amazon.com: Надувной костюм : Clothing</title>
    <span id="productTitle" class="a-size-large">   Надувной костюм, взрослый   </span>
    <span class="a-price"><span class="a-offscreen">$1,019.02</span></span>
    <img alt="x" src="https://m.media-amazon.com/images/I/small._AC_SX300_.jpg" data-old-hires="https://m.media-amazon.com/images/I/71abc._AC_SL1500_.jpg" id="landingImage">`;

  it("берёт название товара, большую картинку и цену", () => {
    expect(parseMeta(page, "https://www.amazon.com/dp/B0")).toMatchObject({
      title: "Надувной костюм, взрослый",
      image: "https://m.media-amazon.com/images/I/71abc._AC_SL1500_.jpg",
      price: 1019.02,
    });
  });
  it("без большой картинки берёт данные галереи или основную картинку", () => {
    expect(parseMeta(`<script>{"hiRes":"https:\\/\\/m.media-amazon.com\\/images\\/I\\/9.jpg","thumb":"x"}</script>`, "https://a.co/d/1").image).toBe("https://m.media-amazon.com/images/I/9.jpg");
    expect(parseMeta(`<img data-old-hires="" id="landingImage" src="https://m.media-amazon.com/images/I/5.jpg">`, "https://a.co/d/1").image).toBe("https://m.media-amazon.com/images/I/5.jpg");
  });
  it("убирает название магазина из заголовка страницы", () => {
    expect(parseMeta("<title>Amazon.com: Чайник</title>", "https://a.co/d/1").title).toBe("Чайник");
  });
  it("картинка из JSON-LD", () => {
    expect(parseMeta(`<script type="application/ld+json">{"@type":"Product","image":["https://cdn.shop.test/p.jpg"],"offers":{"price":"49.90"}}</script>`, "https://shop.test/p")).toMatchObject({ image: "https://cdn.shop.test/p.jpg", price: 49.9 });
  });
});

describe("parsePrice", () => {
  it.each([["19.02", 19.02], ["$1,299.00", 1299], ["1 299,50", 1299.5], ["27990", 27990], ["1,299", 1299], ["12,5", 12.5], ["1.299,00", 1299]])("%s", (raw, n) => expect(parsePrice(raw as string)).toBe(n));
  it.each(["", "abc", "0", "-"])("не цена: «%s»", (raw) => expect(parsePrice(raw)).toBeNull());
});

describe("fetchPreview", () => {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    seen.push(req.url!);
    if (req.url === "/hop") return void res.writeHead(302, { location: "/page" }).end();
    if (req.url === "/to-metadata") return void res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data" }).end();
    if (req.url === "/loop") return void res.writeHead(302, { location: "/loop" }).end();
    if (req.url === "/json") return void res.writeHead(200, { "content-type": "application/json" }).end('{"title":"x"}');
    if (req.url === "/huge") {
      res.writeHead(200, { "content-type": "text/html" });
      res.write('<meta property="og:title" content="Начало">' + " ".repeat(MAX_BYTES + 100 * 1024));
      return void res.end('<meta property="og:description" content="Хвост за пределом">');
    }
    if (req.url === "/slow") return; // не отвечаем
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end('<meta property="og:title" content="Страница"><meta property="og:image" content="https://cdn.shop.test/a.jpg">');
  });
  let origin = "";
  // пропускаем только наш тестовый сервер; всё остальное проверяется как обычно
  const opts = { dispatcher: new Agent(), check: (u: string) => (u.startsWith(origin + "/") ? new URL(u) : publicUrl(u)) };
  beforeAll(async () => { await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
  afterAll(() => { server.closeAllConnections(); server.close(); });

  it("без подмены не обращается к локальному серверу", async () => {
    expect(await fetchPreview(`${origin}/page`)).toBeNull();
    expect(await fetchPreview("http://localhost/")).toBeNull();
    expect(seen).toHaveLength(0);
  });

  it("соединение с закрытым адресом рвётся на этапе DNS", async () => {
    const err = await new Promise<NodeJS.ErrnoException | null>((r) => guardedLookup("localhost", { all: false }, (e) => r(e)));
    expect(err?.code).toBe("EBLOCKED");
  });

  it("читает страницу и идёт по редиректу", async () => {
    expect(await fetchPreview(`${origin}/hop`, 4000, opts)).toMatchObject({ title: "Страница", image: "https://cdn.shop.test/a.jpg" });
    expect(seen).toEqual(["/hop", "/page"]);
  });

  it("редирект на внутренний адрес обрывается", async () => {
    expect(await fetchPreview(`${origin}/to-metadata`, 4000, opts)).toBeNull();
  });

  it("бесконечный редирект, не-HTML и зависший сайт дают null", async () => {
    seen.length = 0;
    expect(await fetchPreview(`${origin}/loop`, 4000, opts)).toBeNull();
    expect(seen.length).toBeLessThanOrEqual(4);
    expect(await fetchPreview(`${origin}/json`, 4000, opts)).toBeNull();
    expect(await fetchPreview(`${origin}/slow`, 300, opts)).toBeNull();
  });

  it("читает не больше установленного предела", async () => {
    expect(await fetchPreview(`${origin}/huge`, 4000, opts)).toMatchObject({ title: "Начало", description: null });
  });
});
