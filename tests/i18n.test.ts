import { describe, expect, it } from "vitest";
import { fmtDate, fmtShort, relDays } from "@/lib/format";
import { asLang, guessLang, ui } from "@/lib/i18n";

describe("язык интерфейса", () => {
  it("неизвестное значение из базы считается русским", () => {
    expect(asLang("en")).toBe("en");
    expect(asLang("de")).toBe("ru");
    expect(asLang(null)).toBe("ru");
  });
  it("язык по умолчанию берётся из Telegram или браузера", () => {
    expect(guessLang("ru")).toBe("ru");
    expect(guessLang("ru-RU,ru;q=0.9,en;q=0.8")).toBe("ru");
    expect(guessLang("uk")).toBe("ru");
    expect(guessLang("en-US,en;q=0.9")).toBe("en");
    expect(guessLang("de")).toBe("en");
    expect(guessLang(undefined)).toBe("ru");
  });
  it("даты и сроки на двух языках", () => {
    expect(fmtDate("2027-05-03")).toBe("3 мая 2027");
    expect(fmtDate("2027-05-03", "en")).toBe("3 May 2027");
    expect(fmtShort("2027-05-03", "en")).toBe("3 May");
    expect(fmtDate(null, "en")).toBe("no date");
    expect(relDays("2027-01-05", "2027-01-01", "en")).toBe("in 4 d");
    expect(relDays("2027-01-05", "2027-01-01")).toBe("через 4 дн.");
  });
  it("в английском словаре не осталось русского текста", () => {
    const walk = (v: unknown): string[] =>
      typeof v === "string" ? [v] : typeof v === "function" ? [String((v as (...a: unknown[]) => unknown)("x", "y", "z", "w"))] : v && typeof v === "object" ? Object.values(v).flatMap(walk) : [];
    expect(walk(ui("en")).filter((s) => /[а-яё]/i.test(s))).toEqual([]);
  });
});
