import { expect, test } from "vitest";
import { phoneAnswer } from "./phoneAnswer";

test.each([
  ["22999998888", { outcome: "valid" }],
  ["2227591234", { outcome: "valid" }],
  ["999998888", { outcome: "missing_area_code", suggestion: "22999998888" }],
  ["27591234", { outcome: "missing_area_code", suggestion: "2227591234" }],
  ["9999", { outcome: "invalid" }],
  ["229999988887", { outcome: "invalid" }],
])("reads %s", (number, answer) => {
  expect(phoneAnswer(number)).toEqual(answer);
});
