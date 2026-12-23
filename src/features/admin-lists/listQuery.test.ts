import { expect, test } from "vitest";
import { matchesSearch } from "./listQuery";

test("the search ignores accents, case and the phone mask, and needs every word", () => {
  const fields = ["Padaria São José", undefined, "ana@example.com", "22999999997"];
  expect(matchesSearch("sao jose", fields)).toBe(true);
  expect(matchesSearch("(22) 99999-9997", fields)).toBe(true);
  expect(matchesSearch("ana@example.com", fields)).toBe(true);
  expect(matchesSearch("padaria maria", fields)).toBe(false);
  expect(matchesSearch("", fields)).toBe(true);
});
