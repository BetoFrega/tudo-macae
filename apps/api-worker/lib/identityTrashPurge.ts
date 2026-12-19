import { AdvertiserProfileAdministrationError } from "@tudomacae/advertiser-identity/administration";
import type { IdentityDeletionPreview } from "@tudomacae/advertiser-identity/identityDeletion";
import { finishInterruptedRestore, identityTrashPurgeAt } from "@tudomacae/advertiser-identity/identityTrash";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { createClassifiedsCapabilities, type ClassifiedsActor } from "./classifiedsCapabilities";
import { createClassifiedsIdentityTrashRegistry, createClassifiedsIdentityTrashStore } from "./db/classifiedsIdentityTrash";

/** Identities purged per hourly run; a backlog drains over later runs. */
const purgeBatch = 10;
/**
 * Never a person: no account or session carries this id, and only the hourly purge builds it. It deletes
 * through the administrators' identity deletion so the audit records the purge like any other deletion.
 */
const trashPurgeActor: ClassifiedsActor = { uid: "identity-trash-purge", admin: true, editor: false, channel: "administration" };

async function purgeOne(capabilities: ReturnType<typeof createClassifiedsCapabilities>, persistence: ClassifiedsPersistence, id: string, now: number) {
  let preview: IdentityDeletionPreview | undefined;
  try {
    preview = await capabilities.read("profiles.identity.preview", { id }) as IdentityDeletionPreview;
  }
  catch (error) {
    if (!(error instanceof AdvertiserProfileAdministrationError && error.code === "notFound")) throw error;
  }
  // Read after the preview: a restore before it shows here, and one after it changes the version the token binds.
  const trashedAt = (await persistence.read("profile", id))?.body.trashedAt;
  if (!preview || typeof trashedAt !== "number" || identityTrashPurgeAt(trashedAt) > now) return false;
  await capabilities.write("profiles.identity.delete", { id, confirmationToken: preview.confirmationToken, confirmedTitle: preview.title,
    reason: "Prazo de 30 dias da lixeira terminou.", idempotencyKey: `identity-trash-purge-${id}-${trashedAt}` });
  return true;
}

/** Deletes each due identity with its ads and catalog, and finishes an interrupted restore; then releases the registration. */
export async function purgeTrashedIdentities(persistence: ClassifiedsPersistence, now: number, correlationId: string) {
  const registry = createClassifiedsIdentityTrashRegistry(persistence);
  const store = createClassifiedsIdentityTrashStore(persistence, () => now);
  const capabilities = createClassifiedsCapabilities({ persistence, actor: trashPurgeActor, correlationId, now: () => now });
  let purged = 0;
  const failures: unknown[] = [];
  for (const id of await registry.due(now, purgeBatch)) {
    // A failed identity stays registered, moved behind the older due ones, so it cannot hold back the rest.
    try {
      if (await purgeOne(capabilities, persistence, id, now)) purged++;
      else await store.change(id, finishInterruptedRestore);
      await registry.release(id);
    }
    catch (error) {
      failures.push(error);
      await registry.postpone(id, now);
    }
  }
  if (failures.length) throw new AggregateError(failures, `${failures.length} identity trash purges failed; ${purged} purged.`);
  return purged;
}
