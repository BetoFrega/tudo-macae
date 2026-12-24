export type AdStatus = "paused" | "active";

/** The owner asked an administrator to look again; the content stays hidden meanwhile. */
export interface ModerationReviewRequest { requestedAt: number; message: string }

export type ModerationRule = "illegal" | "adult" | "rights" | "misleading" | "not_genuine" | "removal_request" | "legal_order";

/** Present while an administrator keeps an Anúncio or Negócio out of every public surface; independent of active/paused. */
export interface ModerationHide {
  hiddenAt: number;
  /** The rule of the Terms the content broke, or the obligation behind the decision. */
  rule: ModerationRule;
  /** Shown to the owner, so it never names who reported the content. */
  reason: string;
  /** The law forbids telling the owner, so owner reads omit this whole object. */
  noticeWithheld?: true | undefined;
  /** Hidden by a report, before any administrator decided. */
  preventive?: true | undefined;
  review?: ModerationReviewRequest | undefined;
  /** Set with the hide and removed once the image CDN holds none of its photos; until then a direct address may still open one. */
  photoPurge?: { startedAt: number; failed?: true | undefined } | undefined;
}

export interface AdImage {
  id: string;
  path: string;
  url?: string | undefined;
  uploadRevision?: number | undefined;
  title?: string | undefined;
  description?: string | undefined;
  order: number;
  pending?: boolean;
}

export interface AdRecord {
  categoryId: string;
  subcategoryId: string;
  advertiserProfileId: string;
  title: string;
  slug: string;
  text: string;
  userId: string;
  status: AdStatus;
  images: AdImage[];
  /** Created by a production journey: readable by its id, never listed or searched. */
  testFixture?: true;
}

export interface AdData extends AdRecord {
  id: string;
  createdAt: number;
  revision?: number | undefined;
  updatedAt?: number | undefined;
  /** Only owner and administrator reads carry these two; public reads omit hidden ads. */
  moderation?: ModerationHide | undefined;
  businessHidden?: boolean | undefined;
}
