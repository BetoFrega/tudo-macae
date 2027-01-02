export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type RecordBody = { [key: string]: Json };
export const recordKinds = [
  "category", "subcategory", "profile", "ad", "catalog", "slugClaim",
  "operation", "audit", "adCleanup", "photoCleanup", "retirement",
] as const;
export type RecordKind = typeof recordKinds[number];
export interface RecordInput {
  kind: RecordKind;
  id: string;
  body: RecordBody;
  /** Parent/source collection scope; preserves the original entity ID. */
  namespace?: string;
  /** Opaque source update version, retained for transfer reconciliation. */
  sourceVersion?: string;
}
export interface StoredRecord extends RecordInput { version: string }
export interface RecordQuery {
  kind: RecordKind;
  /** Records of one scoped collection, such as an `operation` namespace. */
  namespace?: string;
  profileId?: string;
  /** Ads associated with profiles currently owned by this account, plus its unassociated legacy ads. */
  advertiserOwnerId?: string;
  categoryId?: string;
  ownerId?: string;
  subcategoryId?: string;
  status?: string;
  completedPublication?: boolean;
  /** One ad by its id; combined with `publiclyVisible` it reads the ad and its Negócio's moderation in one round trip. */
  id?: string;
  /** Ads neither hidden by an administrator nor under a hidden Negócio. */
  publiclyVisible?: true;
  /** Ads without a hide of their own, whether or not their Negócio is hidden. */
  withoutOwnHide?: true;
  /** Ads with a body of only `createdAt` and the `path` of each uploaded photo, so that no text takes the room of a photo. */
  photosOnly?: true;
  /** Audits of moderation, claim reviews and deletions; every other audit stays out. */
  administrativeHistory?: true;
  /** Moderation decisions or content reports about one Negócio or Anúncio. */
  auditedContent?: { kind: "business" | "ad"; id: string };
  /** Decisions that put hidden content back on the site at this time or later. */
  restoredSince?: number;
  /** Audits of the content reports that this account identified itself in. */
  reportedBy?: string;
  /** Content reports whose decision left one of these photos on the site. */
  keptAnyOf?: string[];
  /** Audits that name one of these photos. */
  photosAnyOf?: string[];
  /** Content reports without a decision. */
  openReports?: true;
  normalizedTitle?: string;
  /** Profiles whose normalized title starts with this already-normalized prefix. */
  normalizedTitlePrefix?: string;
  contact?: string;
  slug?: string;
  claimable?: boolean;
  /** Profiles created through this Business's referral link. */
  referredBy?: string;
  /** Profiles created through the referral link of any of these Businesses. */
  referredByAny?: string[];
  /** Ads of any of these profiles. */
  profileIds?: string[];
  activityArea?: { categoryId: string; subcategoryId: string };
  /** `title` orders profiles by normalized title, then ID: the public Business catalog order. */
  order?: "rank" | "rankDesc" | "createdDesc" | "title";
  after?: string;
  limit?: number;
}
export interface RecordPage {
  items: StoredRecord[];
  scope: string;
  version: number;
  next?: string;
}
/** Sitemap projection of one Anúncio; values come from its stored body unvalidated. */
export interface AdSitemapRow { id: string; slug: unknown; lastModified: unknown }
export interface CatalogActivityArea { categoryId: string; subcategoryId: string }
/** `complete` is false when the response budget cut the Perfis; page the rest pinned to `version`. */
export interface BusinessCatalogRows { profiles: StoredRecord[]; activeAreas: CatalogActivityArea[]; version: number; complete: boolean }
/** `complete` is false when the response budget cut the rows; page both kinds instead. */
export interface CategoryCatalogRows { categories: StoredRecord[]; subcategories: StoredRecord[]; complete: boolean }
export interface OperationIntent {
  actorId: string;
  key: string;
  operation: string;
  input: Json;
}
export interface ReceiptRecord { intent: OperationIntent; result: Json }
export interface IdentityDeletionAudit { reason: string; channel?: "administration" | "mcp"; ownerNotified?: boolean; noticeWithheld?: true }
export interface Transaction {
  read(kind: RecordKind, id: string, namespace?: string): Promise<StoredRecord | null>;
  page(query: RecordQuery, expectedVersion?: number): Promise<RecordPage>;
  /** Every replacement/removal requires a preceding point read. */
  put(record: RecordInput): void;
  remove(kind: RecordKind, id: string, namespace?: string): void;
}
export interface IdentityManifest {
  profile: StoredRecord | null;
  version: number;
  activeReservations: number;
}
export interface PersistenceMetrics {
  operation: "read" | "page" | "commit" | "manifest" | "deleteIdentity" | "expireAudits" | "expireOperations";
  statements: number;
  rowsRead: number;
  rowsWritten: number;
  durationMs: number;
  /** The batch reached D1 and threw; it reports no rows. */
  failed?: boolean;
}
export interface IdentityDeletionCommand<T extends Json> {
  profileId: string;
  expectedVersion: number;
  now: number;
  intent: OperationIntent;
  audit: IdentityDeletionAudit;
  result: T;
  correlationId?: string;
  photoOperationId?: string;
}
export interface ClassifiedsPersistence {
  transferVersion(): Promise<number>;
  /** Coherent point reads, including absences; callback may repeat without effects. */
  snapshot<T>(decide: (reader: Pick<Transaction, "read">) => Promise<T>): Promise<T>;
  readReceipt(actorId: string, key: string): Promise<ReceiptRecord | null>;
  receipts(after?: { actorId: string; key: string }): Promise<ReceiptRecord[]>;
  importRecord(record: RecordInput): Promise<"imported" | "unchanged">;
  importReceipt(record: ReceiptRecord): Promise<"imported" | "unchanged">;
  /** Remove at most one command-sized batch of expired audits; preserve receipts. */
  expireAudits(now: number): Promise<number>;
  /**
   * Remove the `limit` oldest operations of a namespace whose body has `startedAt` at or before `startedBefore`.
   * `oldest` is the earliest `startedAt` that still awaits removal, or `null` when none does.
   */
  expireOperations(input: { namespace: string; startedBefore: number; limit: number }): Promise<{ expired: number; oldest: number | null }>;
  read(kind: RecordKind, id: string, namespace?: string): Promise<StoredRecord | null>;
  /** Pin all pages to the first page's version; restart if it changes. */
  page(query: RecordQuery, expectedVersion?: number): Promise<RecordPage>;
  /** Counts in the database, so no audit travels. */
  countAudits(query: Pick<RecordQuery, "openReports" | "auditedContent"> & { namespace: string }): Promise<number>;
  /** Newest active, published, non-deleting Anúncios in one statement; `limit` is at most `AD_SITEMAP_READ_LIMIT`. */
  adSitemap(limit: number): Promise<AdSitemapRow[]>;
  /** Every Perfil in normalized-title order (optionally one Área's) and every active Área, in one batch. */
  businessCatalog(filter: { activityArea?: CatalogActivityArea }): Promise<BusinessCatalogRows>;
  /** Every Categoria and Subcategoria, each in rank order, in one statement. */
  categoryCatalog(): Promise<CategoryCatalogRows>;
  /** Decision may repeat on a verified concurrent write; no external effects. */
  transact<T extends Json>(intent: OperationIntent | null, decide: (tx: Transaction) => Promise<T>): Promise<{ value: T; replayed: boolean }>;
  /** Constant-size confirmation evidence; full associated contents are paged. */
  manifest(profileId: string, now: number): Promise<IdentityManifest>;
  /** Caller supplies the authorized, validated deletion intent/result. */
  deleteIdentity<T extends Json>(input: IdentityDeletionCommand<T>): Promise<{ value: T; replayed: boolean }>;
}
export class PersistenceConflict extends Error {
  constructor() {
    super("O conjunto mudou. Releia antes de continuar.");
    this.name = "PersistenceConflict";
  }
}
export class IdempotencyConflict extends Error {
  constructor() {
    super("A chave já identifica outro intento.");
    this.name = "IdempotencyConflict";
  }
}
export class PersistenceLimit extends Error {
  constructor() {
    super("Operação de persistência excede o envelope técnico.");
    this.name = "PersistenceLimit";
  }
}
export class IdentityCleanupBlocked extends Error {
  constructor(message = "Fotos pendentes ou antigas impedem a exclusão.") {
    super(message);
    this.name = "IdentityCleanupBlocked";
  }
}
