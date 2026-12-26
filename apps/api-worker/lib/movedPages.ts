import type { ClassifiedsWriteOperation } from "@tudomacae/classifieds-client/protocol";
import { z } from "zod";

const trashed = z.object({ profileId: z.string(), ads: z.array(z.string()) });
const moderated = z.object({ kind: z.enum(["business", "ad"]), id: z.string(), ads: z.array(z.string()) })
  .transform(({ kind, id, ads }) => ({ profileId: kind === "business" ? id : undefined, ads }));

/** A report moves pages only when it hid its content. */
const reported = z.object({ hidden: moderated.nullable() }).transform(({ hidden }) => hidden ?? { profileId: undefined, ads: [] });

/** Reads, from the result of a trash, hide, restore or report, the profile and every ad whose public page it moves. Other writes have none. */
export function movedPagesOf(operation: ClassifiedsWriteOperation) {
  if (operation === "profiles.trash" || operation === "profiles.restore") return trashed;
  if (operation === "moderation.hide" || operation === "moderation.restore") return moderated;
  if (operation === "reports.submitIdentified") return reported;
  return undefined;
}
