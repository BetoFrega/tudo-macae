import { expect, test } from "vitest";
import { formatElapsed } from "../index";

const hour = 60 * 60 * 1000;

test.each([
  [0, "há menos de 1 hora"],
  [hour - 1, "há menos de 1 hora"],
  [hour, "há 1 hora"],
  [47 * hour, "há 47 horas"],
  [48 * hour, "há 2 dias"],
  [71 * hour, "há 2 dias"],
])("%i ms reads as %s", (elapsed, text) => {
  expect(formatElapsed(1_000, 1_000 + elapsed)).toBe(text);
});
