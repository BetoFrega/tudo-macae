interface SourcePermission { capability: string; validFrom: number; expiresAt: number }

/** A revocation takes effect at `revokedAt`, so one dated in the future still allows the use until then. */
export function allowsMediaUse(permission: SourcePermission, revocation: { revokedAt: number } | undefined, at: number) {
  return permission.capability === "mediaUse"
    && permission.validFrom <= at && at < permission.expiresAt
    && !(revocation && revocation.revokedAt <= at);
}
