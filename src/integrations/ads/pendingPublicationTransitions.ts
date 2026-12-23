import { route } from "@/packages/classifieds-api/route";
import type { createPublicationDrafts } from "@tudomacae/ads/publicationDrafts";
type Drafts = ReturnType<typeof createPublicationDrafts>;

export const pendingPublicationTransitions = {
  publish: route<Drafts["publish"]>("publications.publish", (_userId, id, reviewed) => ({ id, reviewed }), true),
  delete: route<Drafts["delete"]>("publications.delete", (_userId, id) => ({ id }), true),
};
