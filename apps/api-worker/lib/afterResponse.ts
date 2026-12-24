export type WaitUntil = (work: Promise<unknown>) => void;
/** Mail that the response does not wait for keeps its whole deadline, however long the request already took. */
export interface MailDelivery { afterResponse: boolean }

/**
 * The web client stops waiting after 5 seconds, and a decision without an answer leaves the public pages cached or
 * shows an error for a change that committed; so purges and notices outlive the request. Without `waitUntil`, the
 * response waits. Cloudflare cuts the work 30 seconds after the response; `sendMail` in `index.ts` already fails each
 * delivery after 2, so a notice always ends in time to record its failure.
 */
export async function afterResponse(waitUntil: WaitUntil | undefined, work: Promise<unknown>) {
  if (waitUntil) waitUntil(work);
  else await work;
}
