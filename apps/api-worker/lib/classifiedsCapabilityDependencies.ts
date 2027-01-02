import type { MailDelivery } from "./afterResponse";
import type { AutomaticBusinessTypes } from "./classifiedsBusinessTypeRequests";
import type { BusinessClaimMail } from "./businessClaimMail";
import type { BusinessClaimPhotoStore } from "@tudomacae/advertiser-identity/businessClaim";
import type { CatalogFlagDecision } from "@tudomacae/advertiser-identity/offeringCatalog";
import type { ClassifiedsPhotos } from "./classifiedsPhotoHttp";
import type { ContactableAccounts } from "./db/classifiedsOfferNotices";
import type { ModerationAccounts, PurgeCachedPhotos } from "./classifiedsModeration";
import type { OfferEvent } from "./offerEvents";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import type { createClassifiedsOfferings } from "./classifiedsOfferings";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import type { ContentReportGates } from "./classifiedsContentReports";

/** What the Classifieds capabilities receive from their HTTP or synthetic-journey composition. */
export interface ClassifiedsCapabilityDependencies extends ContentReportGates {
  persistence: ClassifiedsPersistence; actor?: ClassifiedsActor; correlationId: string;
  now?: () => number; newId?: () => string; photoUrl?: (path: string) => string; photos?: ClassifiedsPhotos; database?: D1Database;
  observeOffering?: Parameters<typeof createClassifiedsOfferings>[0]["observe"];
  environment?: string; release?: string; /** The `business-referral-program` release decision; absent keeps favorites closed. */ referralProgramReleased?: () => Promise<boolean>;
  offeringFlag?: (id: string) => Promise<CatalogFlagDecision>;
  recordOfferEvent?: (event: OfferEvent) => void;
  /** Present with `publicOrigin`; without both, claim decisions are recorded but not e-mailed. */
  sendMail?: (mail: BusinessClaimMail, delivery?: MailDelivery) => Promise<void>;
  publicOrigin?: string;
  /** Addresses of the active administrators; absent, new claims reach only the review queue. */
  administratorEmails?: () => Promise<string[]>;
  /** Names and addresses behind account ids, and role changes; absent, owners get no moderation notice. */
  moderationAccounts?: ModerationAccounts;
  /** Absent, hiding leaves cached photos to the image CDN. */
  purgeCachedPhotos?: PurgeCachedPhotos;
  waitUntil?: (work: Promise<unknown>) => void;
  /** Private storage for claim photos; absent makes photo claims unavailable. */
  claimPhotos?: BusinessClaimPhotoStore;
  /** The `business-claim-photo` release decision; absent keeps photo claims closed. */
  claimPhotosReleased?: () => Promise<boolean>;
  /** The `business-claim-contest` release decision; absent keeps contests closed. */
  claimContestsReleased?: () => Promise<boolean>;
  /** The `business-points-store` release decision, and the favoriters' addresses the new-ad notice needs. */
  pointsStoreReleased?: () => Promise<boolean>; contactableAccounts?: ContactableAccounts;
  /** Our number, while claims confirmed by WhatsApp are released; absent keeps them closed. */
  whatsappReceiver?: () => Promise<string | undefined>;
  /** The `content-moderation` release decision; absent keeps new hides and deletion notices closed. */
  moderationReleased?: () => Promise<boolean>;
  automaticTypes?: AutomaticBusinessTypes | undefined;
}
