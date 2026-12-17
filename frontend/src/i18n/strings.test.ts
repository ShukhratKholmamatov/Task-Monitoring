import { describe, expect, it } from "vitest";
import { S } from "./strings";

const vars = (s: string) => (s.match(/\{\{\s*\w+\s*\}\}/g) ?? []).map((v) => v.replace(/\s/g, "")).sort();

describe("UI strings", () => {
  const entries = Object.entries(S);

  it("has a non-empty uz/ru/en text for every key", () => {
    const missing = entries.filter(([, v]) => v.length !== 3 || v.some((x) => !x.trim())).map(([k]) => k);
    expect(missing).toEqual([]);
  });

  it("uses the same interpolation variables in every language", () => {
    const mismatched = entries.filter(([, [uz, ru, en]]) => {
      const a = vars(uz).join();
      return vars(ru).join() !== a || vars(en).join() !== a;
    });
    expect(mismatched.map(([k]) => k)).toEqual([]);
  });

  it("writes Uzbek with the modifier-letter apostrophes (o‘ g‘), not ASCII quotes", () => {
    // o‘/g‘ take U+2018; ’ after an acronym ("TRACKING’ga") is the tutuq belgisi and is fine.
    const ascii = entries.filter(([, [uz]]) => /(?<![A-Z])[oOgG]['`’]/.test(uz)).map(([k]) => k);
    expect(ascii).toEqual([]);
  });
});
