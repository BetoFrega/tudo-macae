import { describe, expect, test } from "vitest";
import { sourcePermissionIsValidAt, sourcePermissionStateAt } from "../sourcePermissionPolicy";

const now = Date.parse("2026-08-30T15:00:00.000Z");

describe("Source Permission policy", () => {
  test("derives scheduled, valid, expired and revoked boundaries", () => {
    const permission = {
      capability: "monitoring" as const,
      validFrom: now + 1,
      expiresAt: now + 3,
    };

    expect(sourcePermissionStateAt(permission, undefined, now)).toBe("scheduled");
    expect(sourcePermissionStateAt(permission, undefined, now + 1)).toBe("valid");
    expect(sourcePermissionStateAt(
      permission,
      { revokedAt: now + 2 },
      now + 1,
    )).toBe("valid");
    expect(sourcePermissionStateAt(permission, undefined, now + 3)).toBe("expired");
    expect(sourcePermissionStateAt(
      permission,
      { revokedAt: now + 2 },
      now + 2,
    )).toBe("revoked");
    expect(sourcePermissionIsValidAt(
      permission,
      undefined,
      "monitoring",
      now + 1,
    )).toBe(true);
    expect(sourcePermissionIsValidAt(
      permission,
      undefined,
      "reproduction",
      now + 1,
    )).toBe(false);
    expect(sourcePermissionIsValidAt(
      permission,
      undefined,
      "monitoring",
      now + 3,
    )).toBe(false);
  });
});
