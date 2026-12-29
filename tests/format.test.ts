import { describe, expect, it } from "vitest";
import { money } from "@/lib/format";

describe("цена", () => {
  it("в долларах, центы только когда есть", () => {
    expect(money(1200)).toBe("$1,200");
    expect(money(19.99)).toBe("$19.99");
    expect(money(19.5)).toBe("$19.50");
    expect(money(0)).toBe("$0");
  });
});
