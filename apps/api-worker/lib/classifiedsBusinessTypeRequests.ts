import { z } from "zod";
import { createBusinessTypeRequests, type AutomaticBusinessTypePorts, type BusinessTypeDecision, type BusinessTypeDecisionPorts } from "@tudomacae/advertiser-identity/businessTypeRequest";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import type { createCategoryCatalog } from "@tudomacae/categories/categoryCatalog";
import type { createCategoryManagement } from "@tudomacae/categories/categoryManagement";
import { createBusinessTypeJudge, type DecisionModel } from "../adapters/businessTypeJudge";
import type { ModerationAccounts } from "./classifiedsModeration";
import { createClassifiedsProfileStore } from "./db/classifiedsProfiles";
import type { createClassifiedsCategoryStores } from "./db/classifiedsCategories";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { createClassifiedsBusinessTypeRequestStore, createClassifiedsBusinessTypeAnswerStore } from "./db/classifiedsBusinessTypeRequests";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import { escapeHtml, type BusinessClaimMail } from "./businessClaimMail";
import { isSyntheticJourneyEmail } from "./humanChallenge";

const business = z.strictObject({ id: z.string().min(1).max(128) });
const newRequest = business.extend({ text: z.string().max(200) });

/** One message per administrator, so no administrator sees another's address. */
function administratorMail(text: string, forbidden: boolean, publicOrigin: string, to: string): BusinessClaimMail {
  const url = new URL("/admin/categorias", publicOrigin).href;
  const line = `Um negócio pediu o tipo “${text}” no Tudo Macaé.`;
  const closing = forbidden
    ? "O pedido parece proibido pelos Termos: olhe a página antes de responder."
    : "A página está no ar com um tipo da lista até um administrador responder.";
  return { to, subject: `${forbidden ? "Olhe a página: pedido" : "Pedido"} de tipo novo: ${text}`, text: `${line}\n${closing}\n${url}`, html: `<p>${escapeHtml(line)}</p><p>${closing}</p><p><a href="${escapeHtml(url)}">Abrir o pedido</a></p>` };
}

function ownerMail(notice: Parameters<BusinessTypeDecisionPorts["notifyOwner"]>[0], publicOrigin: string, to: string): BusinessClaimMail {
  const url = new URL(businessCanonicalPath({ id: notice.businessId, title: notice.businessName }), publicOrigin).href;
  const line = `A página de ${notice.businessName} ${notice.changed ? "agora aparece" : "continua"} como “${notice.typeName}” no Tudo Macaé.`;
  const reason = `Você tinha pedido o tipo “${notice.requested}”.`;
  return { to, subject: `Seu pedido de tipo para ${notice.businessName} foi respondido`, text: `${line}\n${reason}\n${url}`, html: `<p>${escapeHtml(line)}</p><p>${escapeHtml(reason)}</p><p><a href="${escapeHtml(url)}">Ver a página</a></p>` };
}

/** What the Worker brings for the site to answer a request on its own; absent, every request waits for an administrator. */
export interface AutomaticBusinessTypes {
  ai: DecisionModel;
  released(): Promise<boolean>;
  waitUntil?: ((work: Promise<unknown>) => void) | undefined;
  /** A type changed outside the request, so nothing else will refresh what shows it. */
  changed(): Promise<void>;
}

export function createClassifiedsBusinessTypeRequests(dependencies: {
  automaticTypes?: AutomaticBusinessTypes | undefined;
  persistence: ClassifiedsPersistence; database?: D1Database; now(): number; authenticated(): ClassifiedsActor; administrator(): unknown;
  actor?: ClassifiedsActor; correlationId: string;
  sendMail?: (mail: BusinessClaimMail) => Promise<void>; publicOrigin?: string; administratorEmails?: () => Promise<string[]>;
  moderationAccounts?: ModerationAccounts; newId(): string; photoUrl?: (path: string) => string;
  catalog: ReturnType<typeof createCategoryCatalog>; management: ReturnType<typeof createCategoryManagement>; answers: ReturnType<typeof createClassifiedsCategoryStores>["answers"];
}) {
  const warn = (event: string) => console.warn(JSON.stringify({ severity: "WARNING", event, service: "api-worker", outcome: "failed", correlationId: dependencies.correlationId }));
  const typeOf = async ({ categoryId, subcategoryId }: { categoryId: string; subcategoryId: string }) =>
    (await dependencies.catalog.list()).find(category => category.id === categoryId)?.subcategories.find(subcategory => subcategory.id === subcategoryId);

  /** The type already changed: a failure is only reported. */
  async function notifyOwner(notice: Parameters<BusinessTypeDecisionPorts["notifyOwner"]>[0]) {
    const { sendMail, publicOrigin, moderationAccounts } = dependencies;
    if (!sendMail || !publicOrigin || !moderationAccounts) return;
    try {
      const email = (await moderationAccounts.find([notice.ownerId])).get(notice.ownerId)?.email;
      if (email && !isSyntheticJourneyEmail(email)) await sendMail(ownerMail(notice, publicOrigin, email));
    }
    catch {
      warn("business_type_decision_notice_failed");
    }
  }

  function decisionPorts(): BusinessTypeDecisionPorts {
    const { persistence, now, newId, photoUrl, actor } = dependencies;
    const pages = createClassifiedsProfileStore({ persistence, actorId: actor?.uid ?? "", admin: true, now, newId, ...(photoUrl ? { photoUrl } : {}) });
    return {
      types: {
        async create({ categoryId, name, key }) {
          const created = await dependencies.management.createSubcategory({ categoryId, name, isActive: true, idempotencyKey: key });
          return { categoryId, subcategoryId: created.record.id };
        },
        isActive: area => dependencies.answers.isActive(area),
        nameOf: async area => (await typeOf(area))?.name,
        changeOtherNames: (area, change) => dependencies.answers.changeOtherNames(area, change),
      },
      changeAreas: (businessId, change) => pages.updateActivityAreas(businessId, change),
      notifyOwner,
      async record(answer) {
        try {
          await createClassifiedsBusinessTypeAnswerStore(dependencies.database!).record(answer);
        }
        catch {
          warn("business_type_answer_record_failed");
        }
      },
    };
  }

  /** The request is already kept: a failure is only reported, and the menu count still shows it. */
  async function notify(text: string, forbidden = false) {
    const { sendMail, publicOrigin, administratorEmails, actor } = dependencies;
    // A production journey's request would page the administrators every day.
    if (!sendMail || !publicOrigin || !administratorEmails || isSyntheticJourneyEmail(actor?.email)) return;
    try {
      const sent = await Promise.allSettled((await administratorEmails()).map(to => sendMail(administratorMail(text, forbidden, publicOrigin, to))));
      if (sent.some(result => result.status === "rejected")) throw new Error("undelivered");
    }
    catch {
      warn("business_type_request_notice_failed");
    }
  }
  function automaticPorts(automatic: AutomaticBusinessTypes, database: D1Database): AutomaticBusinessTypePorts {
    return {
      released: automatic.released,
      createdTypes: createClassifiedsBusinessTypeAnswerStore(database).createdTypes,
      judge: createBusinessTypeJudge(automatic.ai, () => dependencies.catalog.list()),
      // Without `waitUntil` the owner waits for the model, and the answer is the same.
      defer: (work) => {
        if (!automatic.waitUntil) return work();
        automatic.waitUntil(work());
      },
      decided: automatic.changed,
      failed: () => warn("business_type_automatic_decision_failed"),
    };
  }

  function requests() {
    const { persistence, database } = dependencies;
    if (!database) throw new Error("Business type requests need the Classifieds database.");
    const automatic = dependencies.automaticTypes;
    return createBusinessTypeRequests({ store: createClassifiedsBusinessTypeRequestStore({ database, persistence }), now: dependencies.now, notify, decision: decisionPorts(), ...(automatic ? { automatic: automaticPorts(automatic, database) } : {}) });
  }
  return {
    reads: {
      "businessTypeRequests.pending": () => {
        dependencies.administrator();
        return requests().listPending();
      },
    },
    writes: {
      "businessTypeRequests.request": (input: unknown) => {
        const userId = dependencies.authenticated().uid;
        const value = newRequest.parse(input);
        return requests().request({ userId, businessId: value.id, text: value.text });
      },
      "businessTypeRequests.decide": (input: unknown) => {
        dependencies.administrator();
        const value = business.extend({ requestedAt: z.number().int(), decision: z.record(z.string(), z.unknown()) }).parse(input);
        return requests().decide({ businessId: value.id, requestedAt: value.requestedAt, decision: value.decision as BusinessTypeDecision });
      },
      "businessTypeRequests.close": (input: unknown) => {
        dependencies.administrator();
        return requests().close({ businessId: business.parse(input).id });
      },
    },
  };
}
