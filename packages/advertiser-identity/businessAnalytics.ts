interface SourceInput {
  source: string;
}

const BUSINESS_SOURCES = new Set([
  "activity_preview",
  "catalog",
  "direct",
  "home",
  "navigation",
  "business_profile",
  "claim_search",
  "site_search",
]);

export function normalizeBusinessAnalyticsSource(source: string | undefined) {
  return source && BUSINESS_SOURCES.has(source) ? source : "direct";
}

interface BusinessInput extends SourceInput {
  businessId: string;
  categoryId?: string;
  subcategoryId?: string;
}

function identifiers(input: BusinessInput) {
  return {
    source_surface: input.source,
    business_id: input.businessId,
    ...(input.categoryId ? { category_id: input.categoryId } : {}),
    ...(input.subcategoryId ? { subcategory_id: input.subcategoryId } : {}),
  };
}

export function businessOpenedEvent(input: BusinessInput) {
  return {
    name: "business_opened",
    properties: identifiers(input),
  } as const;
}

export function businessContactEvent(input: BusinessInput & {
  kind: "phone" | "whatsapp";
  adId?: string;
}) {
  return {
    name: "business_contact_clicked",
    properties: {
      ...identifiers(input),
      contact_kind: input.kind,
      ...(input.adId ? { ad_id: input.adId } : {}),
    },
  } as const;
}

export function businessCatalogEnteredEvent(input: SourceInput) {
  return {
    name: "business_catalog_entered",
    properties: { source_surface: input.source },
  } as const;
}

export function businessActivityEvent(input: SourceInput & {
  categoryId: string;
  subcategoryId: string;
}) {
  return {
    name: "business_activity_selected",
    properties: {
      source_surface: input.source,
      category_id: input.categoryId,
      subcategory_id: input.subcategoryId,
    },
  } as const;
}

/** One event per search: neither the typed text nor each refinement is reported. */
export function businessMuralSearchedEvent() {
  return { name: "business_mural_searched", properties: { source_surface: "home" } } as const;
}

/** `subcategoryId` marks a nearby type chosen after a search without results. */
export function businessMuralFilteredEvent(input: { categoryId?: string; subcategoryId?: string }) {
  return {
    name: "business_mural_filtered",
    properties: {
      source_surface: "home",
      ...(input.categoryId ? { category_id: input.categoryId } : {}),
      ...(input.subcategoryId ? { subcategory_id: input.subcategoryId } : {}),
    },
  } as const;
}

/** `outcome` never carries the typed name: only the listed page a person claims, by id. */
export function businessExistingPageNoticeEvent(input: SourceInput & { matchCount: number; outcome: "shown" | "continued" } | SourceInput & { matchCount: number; outcome: "claimed"; businessId: string }) {
  return {
    name: `business_existing_page_notice_${input.outcome}`,
    properties: {
      source_surface: input.source,
      match_count: input.matchCount,
      ...(input.outcome === "claimed" ? { business_id: input.businessId } : {}),
    },
  } as const;
}

/** The steps of "Esta página é sua?": opened it, saw how the page can look, went on to the claim and, once approved, published the draft. Never carries what the person wrote. */
export function businessClaimPreviewEvent(input: SourceInput & { businessId: string; step: "opened" | "improved_viewed" | "draft_published" } | SourceInput & { businessId: string; step: "claim_followed"; hasDraft: boolean }) {
  return {
    name: `business_claim_preview_${input.step}`,
    properties: {
      source_surface: input.source,
      business_id: input.businessId,
      ...(input.step === "claim_followed" ? { has_draft: input.hasDraft } : {}),
    },
  } as const;
}

/** The steps of the page preview before the account: answered the name, saw the page ready, asked to publish it and published it. Never carries what the person wrote. */
export function businessPagePreviewEvent(input: SourceInput & { step: "started" | "ready_viewed" | "publish_followed" } | SourceInput & { step: "published"; businessId: string }) {
  return {
    name: `business_page_preview_${input.step}`,
    properties: {
      source_surface: input.source,
      ...(input.step === "published" ? { business_id: input.businessId } : {}),
    },
  } as const;
}

/** The page of an approved request opened without the draft kept in this browser, because the check of whose draft it is did not answer. */
export function businessClaimDraftCheckFailedEvent(input: { businessId: string; reason: "timeout" | "request" }) {
  return {
    name: "business_claim_draft_check_failed",
    properties: { business_id: input.businessId, reason: input.reason },
  } as const;
}

export function businessExistingPageCheckFailedEvent(input: SourceInput & { failure: "timeout" | "request" }) {
  return {
    name: "business_existing_page_check_failed",
    properties: { source_surface: input.source, failure: input.failure },
  } as const;
}

export function businessReferralInviteSharedEvent(input: { businessId: string; source: "completion" | "account" }) {
  return {
    name: "business_referral_invite_shared",
    properties: { source_surface: input.source, business_id: input.businessId, share_method: "whatsapp" },
  } as const;
}

export function businessReferralLandedEvent(input: { referrerId: string }) {
  return {
    name: "business_referral_landed",
    properties: { referrer_id: input.referrerId },
  } as const;
}

/** Carries only the Business; PostHog already knows which account acted. */
export function businessFavoriteEvent(input: { businessId: string; favorited: boolean }) {
  return {
    name: input.favorited ? "business_favorited" : "business_unfavorited",
    properties: { source_surface: "business_profile", business_id: input.businessId },
  } as const;
}

export function businessPromotionMaterialCreatedEvent(input: { businessId: string; material: "story" | "etiqueta" | "cardapio"; delivery: "share" | "download" | "print" }) {
  return {
    name: "business_promotion_material_created",
    properties: { business_id: input.businessId, material: input.material, delivery: input.delivery },
  } as const;
}
