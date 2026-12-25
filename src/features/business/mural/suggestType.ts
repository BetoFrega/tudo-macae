import type { BusinessType } from "@tudomacae/advertiser-identity/businessMural";
import { edgeRequestIdHeader, requestCorrelationId } from "@tudomacae/www-origin-routing/contract";
import { headers } from "next/headers";
import { findBusinessType } from "@/integrations/site-search/production";

const typeId = (type: BusinessType) => `${type.categoryId}:${type.subcategoryId}`;

/** The one of `types` that solves what the visitor typed, if any. */
export async function suggestType(search: string, types: BusinessType[]): Promise<BusinessType | undefined> {
  if (types.length === 0) return undefined;
  const correlationId = requestCorrelationId((await headers()).get(edgeRequestIdHeader));
  const options = types.map(type => ({ id: typeId(type), name: `${type.name} | ${type.categoryName}` }));
  const chosen = await findBusinessType(search, options, correlationId ? { correlationId } : {});
  return types.find(type => typeId(type) === chosen);
}
