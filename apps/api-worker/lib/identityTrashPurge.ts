import { AdvertiserProfileAdministrationError } from "@tudomacae/advertiser-identity/administration";
import type { IdentityDeletionPreview } from "@tudomacae/advertiser-identity/identityDeletion";
import { identityTrashPurgeAt } from "@tudomacae/advertiser-identity/identityTrash";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { createClassifiedsCapabilities, type ClassifiedsActor } from "./classifiedsCapabilities";
import { createClassifiedsIdentityTrashRegistry } from "./db/classifiedsIdentityTrash";

/** Identities purged per hourly run; a backlog drains over later runs. */
const purgeBatch = 10;
/**
 * Never a person: no account or session carries this id, and only the hourly purge builds it. It deletes
 * through the administrators' identity deletion so the audit records the purge like any other deletion.
 */
const trashPurgeActor: ClassifiedsActor = { uid: "identity-trash-purge", admin: true, editor: false, channel: "administration" };

/** Deletes each due identity with its ads and catalog; a restored or absent one only leaves the registry. */
export async function purgeTrashedIdentities(persistence: ClassifiedsPersistence, now: number, correlationId: string) {
  const registry = createClassifiedsIdentityTrashRegistry(persistence);
  const capabilities = createClassifiedsCapabilities({ persistence, actor: trashPurgeActor, correlationId, now: () => now });
  let purged = 0;
  for (const id of await registry.due(now, purgeBatch)) {
    let preview: IdentityDeletionPreview | undefined;
    try {
      preview = await capabilities.read("profiles.identity.preview", { id }) as IdentityDeletionPreview;
    }
    catch (error) {
      if (!(error instanceof AdvertiserProfileAdministrationError && error.code === "notFound")) throw error;
    }
    // Read after the preview: a restore before it shows here, and one after it changes the version the token binds.
    const trashedAt = (await persistence.read("profile", id))?.body.trashedAt;
    if (preview && typeof trashedAt === "number" && identityTrashPurgeAt(trashedAt) <= now) {
      await capabilities.write("profiles.identity.delete", { id, confirmationToken: preview.confirmationToken, confirmedTitle: preview.title,
        reason: "Prazo de 30 dias da lixeira terminou.", idempotencyKey: `identity-trash-purge-${id}-${trashedAt}` });
      purged++;
    }
    else if (typeof trashedAt === "number") continue;
    await registry.release(id);
  }
  return purged;
}
