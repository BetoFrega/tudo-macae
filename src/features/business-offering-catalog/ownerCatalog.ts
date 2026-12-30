import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { offeringCatalog, offeringCatalogAvailable } from "@/packages/classifieds-api/offerings";

export interface OwnerCatalog {
  href: string;
  /** Items registered, hidden ones included; unknown when they could not be read. */
  items?: number | undefined;
  /** Items a customer can see; none while an Administrator has the catalog withdrawn. */
  published?: number | undefined;
}

async function registeredItems(businessId: string) {
  const user = await getCurrentUser();
  if (!user) return undefined;
  const { items, withdrawn } = await offeringCatalog.readManagement({ businessId, actor: { id: user.uid, admin: user.isAdmin === true } });
  return { items: items.length, published: withdrawn ? 0 : items.filter(item => item.visible).length };
}

/** What an owner's screens need to lead to the catalog; nothing while the flag does not answer "enabled". */
export async function ownerCatalog(businessId: string): Promise<OwnerCatalog | undefined> {
  const available = await offeringCatalogAvailable(businessId).catch(() => "unavailable" as const);
  if (available !== "enabled") return undefined;
  const counts = await registeredItems(businessId).catch(() => undefined);
  return { href: `/minha-conta/negocios/${businessId}/catalogo`, items: counts?.items, published: counts?.published };
}
