import { z } from "zod";
import { createBusinessTypeRequests, type BusinessTypeDecision, type BusinessTypeDecisionPorts } from "@tudomacae/advertiser-identity/businessTypeRequest";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import type { createCategoryCatalog } from "@tudomacae/categories/categoryCatalog";
import type { createCategoryManagement } from "@tudomacae/categories/categoryManagement";
import type { createCategoryMaintenance } from "@tudomacae/categories/maintenance";
import type { ModerationAccounts } from "./classifiedsModeration";
import { createClassifiedsProfileStore } from "./db/classifiedsProfiles";
import { activityAreaActive } from "./db/classifiedsSupport";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { createClassifiedsBusinessTypeRequestStore } from "./db/classifiedsBusinessTypeRequests";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import { escapeHtml, type BusinessClaimMail } from "./businessClaimMail";
import { isSyntheticJourneyEmail } from "./humanChallenge";

const business = z.strictObject({ id: z.string().min(1).max(128) });
const newRequest = business.extend({ text: z.string().max(200) });

/** One message per administrator, so no administrator sees another's address. */
function administratorMail(text: string, publicOrigin: string, to: string): BusinessClaimMail {
  const url = new URL("/admin/categorias", publicOrigin).href;
  const line = `Um negócio pediu o tipo “${text}” no Tudo Macaé.`;
  const closing = "A página está no ar com um tipo da lista até um administrador responder.";
  return { to, subject: `Pedido de tipo novo: ${text}`, text: `${line}\n${closing}\n${url}`, html: `<p>${escapeHtml(line)}</p><p>${closing}</p><p><a href="${escapeHtml(url)}">Abrir o pedido</a></p>` };
}

function ownerMail(notice: Parameters<BusinessTypeDecisionPorts["notifyOwner"]>[0], publicOrigin: string, to: string): BusinessClaimMail {
  const url = new URL(businessCanonicalPath({ id: notice.businessId, title: notice.businessName }), publicOrigin).href;
  const line = `A página de ${notice.businessName} ${notice.changed ? "agora aparece" : "continua"} como “${notice.typeName}” no Tudo Macaé.`;
  const reason = `Você tinha pedido o tipo “${notice.requested}”.`;
  return { to, subject: `Seu pedido de tipo para ${notice.businessName} foi respondido`, text: `${line}\n${reason}\n${url}`, html: `<p>${escapeHtml(line)}</p><p>${escapeHtml(reason)}</p><p><a href="${escapeHtml(url)}">Ver a página</a></p>` };
}

export function createClassifiedsBusinessTypeRequests(dependencies: {
  persistence: ClassifiedsPersistence; database?: D1Database; now(): number; authenticated(): ClassifiedsActor; administrator(): unknown;
  actor?: ClassifiedsActor; correlationId: string;
  sendMail?: (mail: BusinessClaimMail) => Promise<void>; publicOrigin?: string; administratorEmails?: () => Promise<string[]>;
  moderationAccounts?: ModerationAccounts; newId(): string; photoUrl?: (path: string) => string;
  catalog: ReturnType<typeof createCategoryCatalog>; management: ReturnType<typeof createCategoryManagement>; maintenance: ReturnType<typeof createCategoryMaintenance>;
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
        async isActive({ categoryId, subcategoryId }) {
          if (subcategoryId) return activityAreaActive(persistence, { categoryId, subcategoryId });
          const category = await persistence.read("category", categoryId);
          return category?.body.isActive === true && category.body.deleting !== true;
        },
        nameOf: async area => (await typeOf(area))?.name,
        async addName(area, name) {
          const type = await typeOf(area);
          if (!type || [type.name, ...type.otherNames ?? []].some(known => known.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"))) return;
          const { id, ...record } = type;
          await dependencies.maintenance.updateSubcategory({ ...record, id, categoryId: area.categoryId, subcategoryId: id, otherNames: [...type.otherNames ?? [], name] });
        },
      },
      changeAreas: (businessId, change) => pages.updateActivityAreas(businessId, change),
      notifyOwner,
    };
  }

  /** The request is already kept: a failure is only reported, and the menu count still shows it. */
  async function notify(text: string) {
    const { sendMail, publicOrigin, administratorEmails, actor } = dependencies;
    // A production journey's request would page the administrators every day.
    if (!sendMail || !publicOrigin || !administratorEmails || isSyntheticJourneyEmail(actor?.email)) return;
    try {
      const sent = await Promise.allSettled((await administratorEmails()).map(to => sendMail(administratorMail(text, publicOrigin, to))));
      if (sent.some(result => result.status === "rejected")) throw new Error("undelivered");
    }
    catch {
      warn("business_type_request_notice_failed");
    }
  }
  function requests() {
    const { persistence, database } = dependencies;
    if (!database) throw new Error("Business type requests need the Classifieds database.");
    return createBusinessTypeRequests({ store: createClassifiedsBusinessTypeRequestStore({ database, persistence }), now: dependencies.now, notify, decision: decisionPorts() });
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
        const value = business.extend({ decision: z.record(z.string(), z.unknown()) }).parse(input);
        return requests().decide({ businessId: value.id, decision: value.decision as BusinessTypeDecision });
      },
      "businessTypeRequests.close": (input: unknown) => {
        dependencies.administrator();
        return requests().close({ businessId: business.parse(input).id });
      },
    },
  };
}
