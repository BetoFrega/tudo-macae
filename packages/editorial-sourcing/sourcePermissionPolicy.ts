import type { SourcePermissionCapability } from "./sourcePermissionCapabilities";

export type SourcePermissionState = "scheduled" | "valid" | "expired" | "revoked";

interface PermissionValidity { capability: SourcePermissionCapability; validFrom: number; expiresAt: number }

interface RevocationValidity { revokedAt: number }

export function sourcePermissionStateAt(
  permission: Pick<PermissionValidity, "expiresAt" | "validFrom">,
  revocation: RevocationValidity | undefined,
  now: number,
): SourcePermissionState {
  if (revocation && revocation.revokedAt <= now) return "revoked";
  if (now < permission.validFrom) return "scheduled";
  if (now >= permission.expiresAt) return "expired";
  return "valid";
}

export function sourcePermissionIsValidAt(
  permission: PermissionValidity,
  revocation: RevocationValidity | undefined,
  capability: SourcePermissionCapability,
  now: number,
): boolean {
  return permission.capability === capability
    && sourcePermissionStateAt(permission, revocation, now) === "valid";
}
