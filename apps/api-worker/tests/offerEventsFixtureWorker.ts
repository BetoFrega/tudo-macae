import { createOfferEvents } from "../lib/offerEvents";

/** Records one event with the runtime's own `fetch`, wired as `index.ts` wires it. */
const fixture = {
  fetch(_request: Request, _env: unknown, execution: ExecutionContext) {
    const record = createOfferEvents({
      projectToken: "phc_fixture", environment: "qualification", release: "fixture",
      fetch, waitUntil: promise => execution.waitUntil(promise), log: line => console.warn(line), now: Date.now,
    });
    try {
      record({ name: "advertiser_identity_created", actorId: "owner", identityId: "profile-1", identityType: "personal" });
      return new Response("recorded");
    }
    catch (error) {
      return new Response(String(error), { status: 500 });
    }
  },
};
export default fixture;
