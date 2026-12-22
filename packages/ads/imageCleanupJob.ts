import { createHash } from "node:crypto";

export function adImageCleanupJobId(path: string, kind: "upload" | "remove" = "remove"): string {
  return createHash("sha256").update(`${kind}:${path}`).digest("hex");
}
