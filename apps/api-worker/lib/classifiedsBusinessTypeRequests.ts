import { z } from "zod";
import { createBusinessTypeRequests } from "@tudomacae/advertiser-identity/businessTypeRequest";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { createClassifiedsBusinessTypeRequestStore } from "./db/classifiedsBusinessTypeRequests";
import type { ClassifiedsActor } from "./classifiedsCapabilities";

const business = z.strictObject({ id: z.string().min(1).max(128) });
const newRequest = business.extend({ text: z.string().max(200) });

export function createClassifiedsBusinessTypeRequests(dependencies: { persistence: ClassifiedsPersistence; database?: D1Database; now(): number; authenticated(): ClassifiedsActor; administrator(): unknown }) {
  function requests() {
    const { persistence, database } = dependencies;
    if (!database) throw new Error("Business type requests need the Classifieds database.");
    return createBusinessTypeRequests({ store: createClassifiedsBusinessTypeRequestStore({ database, persistence }), now: dependencies.now });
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
