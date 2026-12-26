import { expect, test } from "vitest";
import { formatWhatsappNumber, personName } from "./presentation";

test.each([["5522999990000", "(22) 99999-0000"], ["552231880088", "(22) 3188-0088"], ["12025550123", "+12025550123"]])("the number %s reads %s", (number, shown) => {
  expect(formatWhatsappNumber(number)).toBe(shown);
});

test("a person without a profile name is shown by number, and without either says so", () => {
  expect(personName({ name: null, number: "5522999990000" })).toBe("(22) 99999-0000");
  expect(personName({ name: null, number: null })).toBe("Pessoa sem nome nem número");
});
