import { isPublicAdProfileId } from "@tudomacae/ads/publicDiscovery";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";

const parameters: Record<ModerationTargetKind, string> = { ad: "anuncio", business: "negocio" };

export const reportPath = (kind: ModerationTargetKind, id: string) => `/denunciar?${parameters[kind]}=${encodeURIComponent(id)}`;

/** Names a report form as one identifier, for the links that confirm an address and come back to it. */
export const reportContinuation = (kind: ModerationTargetKind, id: string) => `${kind}-${id}`;

export function continuedReportPath(continuation: string | undefined) {
  const [, kind, id] = /^(ad|business)-([\s\S]+)$/u.exec(continuation ?? "") ?? [];
  return kind && isPublicAdProfileId(id) ? reportPath(kind as ModerationTargetKind, id) : undefined;
}

export function openReportContinuation({ pathname, search }: { pathname: string; search: string }) {
  if (pathname !== "/denunciar") return undefined;
  const query = new URLSearchParams(search);
  for (const kind of ["ad", "business"] as const) {
    const id = query.get(parameters[kind]);
    if (id) return reportContinuation(kind, id);
  }
  return undefined;
}
