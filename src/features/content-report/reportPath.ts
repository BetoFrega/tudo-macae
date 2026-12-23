import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";

export const reportPath = (kind: ModerationTargetKind, id: string) => `/denunciar?${kind === "ad" ? "anuncio" : "negocio"}=${encodeURIComponent(id)}`;
