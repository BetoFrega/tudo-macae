import type { ClassifiedsWriteOperation } from "@tudomacae/classifieds-client/protocol";
import { z } from "zod";

const trashed = z.object({ profileId: z.string(), ads: z.array(z.string()) });
const moderated = z.object({ kind: z.enum(["business", "ad"]), id: z.string(), ads: z.array(z.string()) })
  .transform(({ kind, id, ads }) => ({ profileId: kind === "business" ? id : undefined, ads }));

/** Reads, from the result of a trash, hide or restore, the profile and every ad whose public page it moves. Other writes have none. */
export function movedPagesOf(operation: ClassifiedsWriteOperation) {
  if (operation === "profiles.trash" || operation === "profiles.restore") return trashed;
  if (operation === "moderation.hide" || operation === "moderation.restore") return moderated;
  return undefined;
}
