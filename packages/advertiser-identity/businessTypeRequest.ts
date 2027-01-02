import { z } from "zod";
import { decideBusinessTypeAutomatically, type BusinessTypeJudgment } from "./businessTypeAutomaticDecision";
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

type Area = PendingBusinessTypeRequest["activityAreas"][number];

export interface WaitingBusinessTypeRequest extends PendingBusinessTypeRequest { ownerId: string }

/** A page declares at most this many types. */
const areasLimit = 3;

/**
 * The page's types once it takes the decided one. Its only type was the provisional one, so it is replaced.
 * With several, the request does not say which was provisional, so none is removed.
 */
function areasWith(current: Area[], decided: Area): Area[] {
  if (current.some(area => area.categoryId === decided.categoryId && area.subcategoryId === decided.subcategoryId)) return current;
  if (current.length <= 1) return [decided];
  if (current.length >= areasLimit) throw new Error("The page already declares every type it can.");
  return [...current, decided];
}

/** The most other names a type holds, as the taxonomy reads them back. */
const otherNamesLimit = 50;

/**
 * The type's other names once it keeps the requested word. A word that does not fit is refused,
 * so the administrator answers again without keeping it.
 */
function namesWith({ name, otherNames }: { name: string; otherNames: string[] }, requested: string): string[] {
  const fold = (text: string) => text.toLocaleLowerCase("pt-BR");
  if ([name, ...otherNames].some(known => fold(known) === fold(requested))) return otherNames;
  if (otherNames.length >= otherNamesLimit) throw new Error("The type holds no more names.");
  return [...otherNames, requested];
}

const decisionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("create"), categoryId: z.string().min(1).max(128), name: requestedName }),
  z.strictObject({ kind: z.literal("existing"), categoryId: z.string().min(1).max(128), subcategoryId: z.string().min(1).max(128), keepName: z.boolean() }),
]);
export type BusinessTypeDecision = z.input<typeof decisionSchema>;

export interface BusinessTypeDecisionPorts {
  types: {
    /** The same `key` answers with the type it already created. */
    create(input: { categoryId: string; name: string; key: string }): Promise<Area>;
    nameOf(area: Area): Promise<string | undefined>;
    /** Changes the type's other names in one transaction. */
    changeOtherNames(area: Area, change: (current: { name: string; otherNames: string[] }) => string[]): Promise<void>;
    /** Whether a page may take it: the category, and the type when one is named, are active. */
    isActive(area: { categoryId: string; subcategoryId?: string }): Promise<boolean>;
  };
  /** Changes the types of the page in one transaction. */
  changeAreas(businessId: string, change: (current: Area[]) => Area[]): Promise<void>;
  /** Tells the owner the type that answers the request. It owns its failures: the answer stands either way. */
  notifyOwner(notice: { ownerId: string; businessId: string; businessName: string; typeName: string; requested: string; changed: boolean }): Promise<void>;
  /** Keeps who answered a request, with what, and what the page had. It owns its failures: the answer stands either way. */
  record(answer: BusinessTypeAnswer): Promise<void>;
}

export interface BusinessTypeAnswer {
  businessId: string;
  requestedAt: number;
  answeredAt: number;
  answeredBy: "site" | "administrator";
  text: string;
  area: Area;
  createdType: boolean;
  previousAreas: Area[];
}

/** The type that answers a request: a new one, or one that exists and may keep the requested word. */
async function takenType({ types }: BusinessTypeDecisionPorts, decision: z.output<typeof decisionSchema>, request: WaitingBusinessTypeRequest, onCreated?: (area: Area) => Promise<void>): Promise<{ area: Area; typeName: string }> {
  if (decision.kind === "create") {
    const area = await types.create({ categoryId: decision.categoryId, name: decision.name, key: `type-request:${request.businessId}:${request.requestedAt}:${decision.categoryId}:${decision.name}` });
    await onCreated?.(area);
    return { area, typeName: decision.name };
  }
  const area = { categoryId: decision.categoryId, subcategoryId: decision.subcategoryId };
  const typeName = await types.nameOf(area);
  if (!typeName) throw new AdvertiserProfileAccessError("not-found");
  if (decision.keepName) await types.changeOtherNames(area, current => namesWith(current, request.text));
  return { area, typeName };
}

/** The site's own answer to a request, before any administrator hears of it. */
export interface AutomaticBusinessTypePorts {
  released(): Promise<boolean>;
  judge(text: string): Promise<BusinessTypeJudgment>;
  /** Runs `work` after the answer to the owner is sent. */
  defer(work: () => Promise<void>): Promise<void> | void;
  decided(): Promise<void>;
  /** The request stays waiting; the failure is only reported. */
  failed(error: unknown): void;
  /** The one type each page may have created without an administrator. */
  createdTypes: {
    has(businessId: string): Promise<boolean>;
    /** `false` when the page already has one: of two requests at once, one takes it. */
    claim(creation: BusinessTypeCreation): Promise<boolean>;
    /** The type exists from here on: the page keeps its claim whatever fails next. */
    created(creation: BusinessTypeCreation, area: Area): Promise<void>;
    /** Only for a creation that left no type behind. */
    release(creation: BusinessTypeCreation): Promise<void>;
  };
}

export interface BusinessTypeCreation { businessId: string; requestedAt: number; text: string; at: number }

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
  /** The request a page has waiting, with the account that owns the page. */
  waiting(businessId: string): Promise<WaitingBusinessTypeRequest | undefined>;
  /** With `requestedAt`, a request the owner replaced since then stays open. */
  close(request: { businessId: string; closedAt: number; requestedAt?: number }): Promise<void>;
}

/** An administrator answers at most this many at a time; answering them shows the next ones. */
const listLimit = 100;

export function createBusinessTypeRequests(dependencies: {
  store: BusinessTypeRequestStore; now(): number;
  /**
   * Tells the administrators that a request waits; `forbidden` asks them to look at the page.
   * It owns its failures: the request is kept either way.
   */
  notify?: (text: string, forbidden?: boolean) => Promise<void>;
  automatic?: AutomaticBusinessTypePorts;
  decision?: BusinessTypeDecisionPorts;
}) {
  const { store } = dependencies;

  /**
   * Answers the request as an administrator would. `false` leaves it waiting: the page already had its type
   * created this way.
   */
  async function answerAs(automatic: AutomaticBusinessTypePorts, request: { businessId: string; text: string; requestedAt: number }, decision: BusinessTypeDecision) {
    const { createdTypes } = automatic;
    if (await createdTypes.has(request.businessId)) return false;
    const creation = decision.kind === "create" ? { businessId: request.businessId, requestedAt: request.requestedAt, text: request.text, at: dependencies.now() } : undefined;
    if (creation && !await createdTypes.claim(creation)) return false;
    let created = false;
    try {
      await answer({ businessId: request.businessId, requestedAt: request.requestedAt, decision }, "site", async (area) => {
        created = true;
        if (creation) await createdTypes.created(creation, area);
      });
    }
    catch (error) {
      if (creation && !created) await createdTypes.release(creation);
      throw error;
    }
    // Answered: a failure from here on must not tell anyone the request still waits.
    await automatic.decided().catch(automatic.failed);
    return true;
  }

  /** A request the site cannot answer waits for an administrator, who hears of it once unless it is forbidden. */
  async function answerAutomatically(automatic: AutomaticBusinessTypePorts, input: { businessId: string; text: string; requestedAt: number; started: boolean }) {
    let forbidden = false;
    try {
      const decision = decideBusinessTypeAutomatically(input.text, await automatic.judge(input.text));
      if (decision === "forbidden") forbidden = true;
      else if (decision && await answerAs(automatic, input, decision)) return;
    }
    catch (error) {
      automatic.failed(error);
    }
    if (input.started || forbidden) await dependencies.notify?.(input.text, forbidden);
  }

  /** The page takes a new type or one that exists. Returns the types before and after. */
  async function answer(input: { businessId: string; requestedAt: number; decision: BusinessTypeDecision }, answeredBy: BusinessTypeAnswer["answeredBy"], onCreated?: (area: Area) => Promise<void>) {
    const decision = decisionSchema.parse(input.decision);
    const ports = dependencies.decision;
    if (!ports) throw new Error("Deciding a business type request needs its ports.");
    const request = await store.waiting(input.businessId);
    if (request?.requestedAt !== input.requestedAt) throw new AdvertiserProfileAccessError("not-found");
    // Both refusals come before anything is created or renamed.
    areasWith(request.activityAreas, { categoryId: decision.categoryId, subcategoryId: decision.kind === "existing" ? decision.subcategoryId : "" });
    const chosen = decision.kind === "existing" ? { categoryId: decision.categoryId, subcategoryId: decision.subcategoryId } : { categoryId: decision.categoryId };
    if (!await ports.types.isActive(chosen)) throw new AdvertiserProfileAccessError("not-found");
    const { area, typeName } = await takenType(ports, decision, request, onCreated);
    let before = request.activityAreas;
    let after = before;
    await ports.changeAreas(request.businessId, (current) => {
      before = current;
      after = areasWith(current, area);
      return after;
    });
    const answeredAt = dependencies.now();
    await store.close({ businessId: request.businessId, closedAt: answeredAt, requestedAt: request.requestedAt });
    await ports.record({ businessId: request.businessId, requestedAt: request.requestedAt, answeredAt, answeredBy, text: request.text, area, createdType: decision.kind === "create", previousAreas: before });
    await ports.notifyOwner({ ownerId: request.ownerId, businessId: request.businessId, businessName: request.businessName, typeName, requested: request.text, changed: after !== before });
    return { previous: before, current: after };
  }

  const requests = {
    /** Only the owner of a page asks for its type. */
    async request(input: { userId: string; businessId: string; text: string }) {
      const text = requestedName.parse(input.text);
      if (await store.businessOwner(input.businessId) !== input.userId) throw new AdvertiserProfileAccessError("not-found");
      const requestedAt = dependencies.now();
      const started = await store.save({ businessId: input.businessId, text, requestedAt });
      const automatic = dependencies.automatic;
      if (automatic && await automatic.released()) await automatic.defer(() => answerAutomatically(automatic, { businessId: input.businessId, text, requestedAt, started }));
      // A request already waiting was announced: asking again must not fill the administrators' inboxes.
      else if (started) await dependencies.notify?.(text);
      return { requested: true };
    },
    listPending: () => store.pending(listLimit),
    /** An administrator answers a request. */
    decide: (input: { businessId: string; requestedAt: number; decision: BusinessTypeDecision }) => answer(input, "administrator"),
    async close(input: { businessId: string }) {
      await store.close({ businessId: input.businessId, closedAt: dependencies.now() });
      return { closed: true };
    },
  };
  return requests;
}
