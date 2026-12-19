import { AdOperationError } from "./operationError";
import { assertEmailAllowsPublication, assertPublishableProfile } from "./publicationEligibility";
import { hasCompletedPublication } from "./visibility";

interface AdAuthorityRecord { userId: string; advertiserProfileId?: string | undefined; deleting?: boolean | undefined; status?: string | undefined; publicationState?: string | undefined; trashRestoreStatus?: string | undefined; revision: number }
interface ProfileAuthorityRecord { userId?: unknown; deleting?: unknown; trashedAt?: unknown; title?: unknown; contacts?: unknown }

const trashedProfileMessage = "Este perfil está na lixeira. Restaure o perfil antes de usar ou alterar seus anúncios.";

/** These decisions use fresh transaction values; persistence owns applying the effects. */
export function createAdAuthority(actor: { id: string; admin: boolean; emailVerified: boolean }) {
  const deny = () => {
    throw new AdOperationError("forbidden", "Anúncio não disponível nesta conta.");
  };
  function owner(userId: unknown, allowAdmin = true) {
    if (userId !== actor.id && !(allowAdmin && actor.admin)) deny();
  }
  function profile(value: ProfileAuthorityRecord | null, userId: unknown, allowAdmin = false) {
    if (!value || value.deleting || (value.userId !== userId && !(allowAdmin && actor.admin))) deny();
    if (value?.trashedAt !== undefined) throw new AdOperationError("conflict", trashedProfileMessage);
  }
  function authorize(ad: AdAuthorityRecord, value: ProfileAuthorityRecord | null, allowAdmin = true) {
    if (ad.deleting) deny();
    if (ad.advertiserProfileId) {
      if (!value || value.deleting) deny();
      owner(value?.userId, allowAdmin);
    }
    else owner(ad.userId, allowAdmin);
  }
  function completed(ad: AdAuthorityRecord) {
    if (!hasCompletedPublication(ad.publicationState === undefined ? {} : { publicationState: ad.publicationState })) throw new AdOperationError("conflict", "Conclua a publicação antes de editar o anúncio.");
  }
  /** A trashed profile's ads wait unchanged for restore; editing or deleting one would break that promise. */
  function untrashed(ad: AdAuthorityRecord) {
    if (ad.trashRestoreStatus !== undefined) throw new AdOperationError("conflict", trashedProfileMessage);
  }
  return {
    owner, profile, authorize, completed, untrashed,
    canListForProfile(value: ProfileAuthorityRecord | null) { return !!value && !value.deleting && value.trashedAt === undefined; },
    administrator() { if (!actor.admin) deny(); },
    create(value: ProfileAuthorityRecord | null) {
      profile(value, actor.id);
      assertEmailAllowsPublication(actor.emailVerified, undefined, "active");
      assertPublishableProfile(value);
    },
    mutate(ad: AdAuthorityRecord, nextStatus: string | undefined) {
      completed(ad);
      untrashed(ad);
      assertEmailAllowsPublication(actor.emailVerified, ad.status, nextStatus);
    },
    publish(ad: AdAuthorityRecord, revision: number | undefined) {
      if (ad.publicationState !== "published") {
        if (ad.revision !== revision) throw new AdOperationError("conflict", "Releia a publicação antes de publicar.");
        assertEmailAllowsPublication(actor.emailVerified, undefined, "active");
      }
    },
  };
}
