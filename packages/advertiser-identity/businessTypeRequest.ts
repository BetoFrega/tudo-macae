import { z } from "zod";
import { AdvertiserProfileAccessError } from "./lib/advertiserProfileRules";

export const businessTypeNameLength = { min: 2, max: 60 };

const requestedName = z.string().transform(value => value.trim().replace(/\s+/gu, " "))
  .pipe(z.string().min(businessTypeNameLength.min, "Escreva o tipo que você procura.").max(businessTypeNameLength.max, "Use no máximo 60 letras."));

export interface PendingBusinessTypeRequest {
  businessId: string;
  businessName: string;
  /** The types the page shows while the request waits. */
  activityAreas: { categoryId: string; subcategoryId: string }[];
  text: string;
  requestedAt: number;
}

export interface BusinessTypeRequestStore {
  /** The account that owns a Business page, or none when there is no such page. */
  businessOwner(businessId: string): Promise<string | undefined>;
  /**
   * One request per page: a new one replaces the text and waits again. Stores nothing once the page is gone.
   * `true` when the page had no request waiting.
   */
  save(request: { businessId: string; text: string; requestedAt: number }): Promise<boolean>;
  /** The oldest waiting requests, with their pages, in one read. */
  pending(limit: number): Promise<PendingBusinessTypeRequest[]>;
  close(request: { businessId: string; closedAt: number }): Promise<void>;
}

/** An administrator answers at most this many at a time; answering them shows the next ones. */
const listLimit = 100;

export function createBusinessTypeRequests(dependencies: {
  store: BusinessTypeRequestStore; now(): number;
  /** Tells the administrators that a request waits. It owns its failures: the request is kept either way. */
  notify?: (text: string) => Promise<void>;
}) {
  const { store } = dependencies;
  return {
    /** Only the owner of a page asks for its type. */
    async request(input: { userId: string; businessId: string; text: string }) {
      const text = requestedName.parse(input.text);
      if (await store.businessOwner(input.businessId) !== input.userId) throw new AdvertiserProfileAccessError("not-found");
      const started = await store.save({ businessId: input.businessId, text, requestedAt: dependencies.now() });
      // A request already waiting was announced: asking again must not fill the administrators' inboxes.
      if (started) await dependencies.notify?.(text);
      return { requested: true };
    },
    listPending: () => store.pending(listLimit),
    async close(input: { businessId: string }) {
      await store.close({ businessId: input.businessId, closedAt: dependencies.now() });
      return { closed: true };
    },
  };
}
