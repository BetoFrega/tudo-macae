import { expect, test } from "vitest";
import { noticeCause } from "../lib/noticeCause";

test("a failed notice names each refusal once and never repeats provider text", () => {
  const refusal = (code: unknown) => Object.assign(new Error("ana@example.com refused"), { code });
  expect(noticeCause([refusal("E_RECIPIENT_SUPPRESSED"), refusal("E_DAILY_LIMIT_EXCEEDED"), refusal("E_DAILY_LIMIT_EXCEEDED")]))
    .toBe("E_DAILY_LIMIT_EXCEEDED,E_RECIPIENT_SUPPRESSED");
  expect(noticeCause([new TypeError("down"), new Error("down"), "down"])).toBe("TypeError,send_failed");
  expect(noticeCause([refusal("E_ana@example.com"), refusal(550)])).toBe("send_failed");
});
