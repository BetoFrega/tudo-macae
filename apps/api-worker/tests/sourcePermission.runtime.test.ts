import { expect, test } from "vitest";
import { allowsMediaUse } from "../lib/sourcePermission";

const now = 1_000;
const permission = { capability: "mediaUse", validFrom: now, expiresAt: now + 1 };

test.each([
  ["accepts a permission from its first instant", {}, undefined, true],
  ["refuses a permission that has not started", { validFrom: now + 1, expiresAt: now + 2 }, undefined, false],
  ["refuses a permission from its expiry", { validFrom: now - 1, expiresAt: now }, undefined, false],
  ["refuses a permission granted for another use", { capability: "monitoring" }, undefined, false],
  ["accepts a permission until a later revocation", {}, { revokedAt: now + 1 }, true],
  ["refuses a permission from the instant of its revocation", {}, { revokedAt: now }, false],
])("%s", (_rule, change, revocation, allowed) => {
  expect(allowsMediaUse({ ...permission, ...change }, revocation, now)).toBe(allowed);
});
