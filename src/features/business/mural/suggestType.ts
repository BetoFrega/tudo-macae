import type { BusinessType } from "@tudomacae/advertiser-identity/businessMural";
import { edgeRequestIdHeader, requestCorrelationId } from "@tudomacae/www-origin-routing/contract";
import { headers } from "next/headers";
import { findBusinessType } from "@/integrations/site-search/production";

const typeId = (type: BusinessType) => `${type.categoryId}:${type.subcategoryId}`;

/** The one of `types` that solves what the visitor typed, if any. */
/** `route` is the screen that asks, for the signals of the site search. */
export async function suggestType(search: string, types: BusinessType[], route?: "/crie-sua-pagina/publicar"): Promise<BusinessType | undefined> {
  if (types.length === 0) return undefined;
  const correlationId = requestCorrelationId((await headers()).get(edgeRequestIdHeader));
  const options = types.map(type => ({ id: typeId(type), name: `${type.name} | ${type.categoryName}` }));
  const chosen = await findBusinessType(search, options, correlationId ? { correlationId } : {}, route);
  return types.find(type => typeId(type) === chosen);
}
