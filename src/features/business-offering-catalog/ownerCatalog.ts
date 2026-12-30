import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { offeringCatalog, offeringCatalogAvailable } from "@/packages/classifieds-api/offerings";

export interface OwnerCatalog {
  href: string;
  /** Items registered, hidden ones included; unknown when they could not be read. */
  items?: number | undefined;
}

async function registeredItems(businessId: string) {
  const user = await getCurrentUser();
  if (!user) return undefined;
  const { items } = await offeringCatalog.readManagement({ businessId, actor: { id: user.uid, admin: user.isAdmin === true } });
  return items.length;
}

/** What an owner's screens need to lead to the catalog. A failed read leaves them as they are without it. */
export async function ownerCatalog(businessId: string): Promise<OwnerCatalog | undefined> {
  const [available, items] = await Promise.all([
    offeringCatalogAvailable(businessId).catch(() => "unavailable" as const),
    registeredItems(businessId).catch(() => undefined),
  ]);
  if (available !== "enabled") return undefined;
  return { href: `/minha-conta/negocios/${businessId}/catalogo`, items };
}
