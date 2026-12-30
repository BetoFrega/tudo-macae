import { z } from "zod";
import { createBusinessTypeRequests } from "@tudomacae/advertiser-identity/businessTypeRequest";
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

export function createClassifiedsBusinessTypeRequests(dependencies: {
  persistence: ClassifiedsPersistence; database?: D1Database; now(): number; authenticated(): ClassifiedsActor; administrator(): unknown;
  actor?: ClassifiedsActor; correlationId: string;
  sendMail?: (mail: BusinessClaimMail) => Promise<void>; publicOrigin?: string; administratorEmails?: () => Promise<string[]>;
}) {
  /** The request is already kept: a failure is only reported, and the menu count still shows it. */
  async function notify(text: string) {
    const { sendMail, publicOrigin, administratorEmails, actor, correlationId } = dependencies;
    // A production journey's request would page the administrators every day.
    if (!sendMail || !publicOrigin || !administratorEmails || isSyntheticJourneyEmail(actor?.email)) return;
    try {
      const sent = await Promise.allSettled((await administratorEmails()).map(to => sendMail(administratorMail(text, publicOrigin, to))));
      if (sent.some(result => result.status === "rejected")) throw new Error("undelivered");
    }
    catch {
      console.warn(JSON.stringify({ severity: "WARNING", event: "business_type_request_notice_failed", service: "api-worker", outcome: "failed", correlationId }));
    }
  }
  function requests() {
    const { persistence, database } = dependencies;
    if (!database) throw new Error("Business type requests need the Classifieds database.");
    return createBusinessTypeRequests({ store: createClassifiedsBusinessTypeRequestStore({ database, persistence }), now: dependencies.now, notify });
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
      "businessTypeRequests.close": (input: unknown) => {
        dependencies.administrator();
        return requests().close({ businessId: business.parse(input).id });
      },
    },
  };
}
