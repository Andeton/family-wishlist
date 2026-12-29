import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { safeUrl } from "@/lib/format";
import { signSession, verifySession } from "@/lib/session";
import { verifyInitData } from "@/lib/telegram";

const BOT = "123456:TEST-TOKEN";

/** Собирает initData так, как это делает Telegram. */
function initData(fields: Record<string, string>, token = BOT) {
  const check = Object.entries(fields).map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}
const now = Date.parse("2026-12-29T12:00:00Z");
const fresh = String(now / 1000 - 60);
const user = JSON.stringify({ id: 42, first_name: "Аня" });

describe("verifyInitData", () => {
  it("принимает подпись Telegram", () => {
    expect(verifyInitData(initData({ auth_date: fresh, user, query_id: "q" }), BOT, 3600, now)).toMatchObject({ id: 42 });
  });
  it("отклоняет подмену пользователя", () => {
    const forged = initData({ auth_date: fresh, user }).replace("42", "43");
    expect(verifyInitData(forged, BOT, 3600, now)).toBeNull();
  });
  it("отклоняет подпись другим токеном, старые данные и мусор", () => {
    expect(verifyInitData(initData({ auth_date: fresh, user }, "999:OTHER"), BOT, 3600, now)).toBeNull();
    expect(verifyInitData(initData({ auth_date: String(now / 1000 - 7200), user }), BOT, 3600, now)).toBeNull();
    expect(verifyInitData(initData({ user }), BOT, 3600, now)).toBeNull();
    expect(verifyInitData("", BOT)).toBeNull();
    expect(verifyInitData("hash=zz&user=1", BOT)).toBeNull();
  });
});

describe("сессия", () => {
  it("подписывает и проверяет", async () => {
    expect(await verifySession(await signSession("member-1"))).toBe("member-1");
  });
  it("отклоняет подделку, чужой алгоритм и истёкший токен", async () => {
    const token = await signSession("member-1");
    const [h, , s] = token.split(".");
    const payload = Buffer.from(JSON.stringify({ sub: "member-2", exp: 9999999999 })).toString("base64url");
    expect(await verifySession(`${h}.${payload}.${s}`)).toBeNull();
    const none = Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url");
    expect(await verifySession(`${none}.${payload}.`)).toBeNull();
    expect(await verifySession(await signSession("member-1", -10))).toBeNull();
    expect(await verifySession(undefined)).toBeNull();
  });
});

describe("safeUrl", () => {
  it("пропускает только http(s)", () => {
    expect(safeUrl("ozon.ru/product/1")).toEqual({ url: "https://ozon.ru/product/1", site: "ozon.ru" });
    expect(safeUrl("https://www.muztorg.ru/x")?.site).toBe("muztorg.ru");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("data:text/html,x")).toBeNull();
    expect(safeUrl("localhost")).toBeNull();
  });
});
