import { expect, test } from "vitest";
import { matchesSearch } from "./matchesSearch";

const texts = ["Padaria São João", "joana@example.com", undefined];

test.each([
  ["", true],
  ["padaria sao", true],
  ["JOÃO padaria", true],
  ["joana@example", true],
  ["padaria pedro", false],
  ["(22) 99999-1", true],
  ["+55 (22) 99999-1234", true],
  ["99999", true],
  ["88888", false],
  ["22", false],
])("searching %j finds the record: %s", (query, found) => {
  expect(matchesSearch(query, texts, ["22999991234"])).toBe(found);
});
