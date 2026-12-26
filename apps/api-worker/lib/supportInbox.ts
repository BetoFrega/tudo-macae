import { randomUUID } from "node:crypto";
import { createSupportInbox, type SupportNotice } from "@tudomacae/support-inbox";
import { carriesClaimCode } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import { afterResponse, type MailDelivery, type WaitUntil } from "./afterResponse";
import type { BusinessClaimMail } from "./businessClaimMail";
import { readAdministratorEmails } from "./db/identityAccounts";
import { createSupportInboxStore } from "./db/supportInbox";
import { eventOrigin } from "./eventOrigin";
import { flagReleasedOrFailed } from "./flagRelease";
import { noticeCause } from "./noticeCause";
import { supportInboxMails } from "./supportInboxMail";
import { readInboxDelivery } from "./whatsappInboxDelivery";
import { createWhatsappSender } from "./whatsappMessages";

const supportInboxFlag = "whatsapp-support-inbox";

/** `WHATSAPP_ACCESS_TOKEN` is a Worker secret; without it nobody could be answered, so nothing is received either. */
type SupportInboxEnv = Env & { WHATSAPP_ACCESS_TOKEN?: string };

export type SupportInboxDependencies = {
  accounts: D1Database;
  /** The request the logs are found by. */
  correlationId: string | null;
  sendMail(mail: BusinessClaimMail, delivery?: MailDelivery): Promise<void>;
  waitUntil?: WaitUntil | undefined;
  /** Reaches Meta; tests replace it. */
  whatsappRequest?: typeof fetch | undefined;
};

/** The inbox of our WhatsApp number, or `undefined` while a setting is missing or the release is off. A flag that could not be read throws. */
export async function releasedSupportInbox(env: SupportInboxEnv, { accounts, correlationId, sendMail, waitUntil, whatsappRequest }: SupportInboxDependencies) {
  const { WHATSAPP_ACCESS_TOKEN: accessToken, WHATSAPP_PHONE_NUMBER_ID: phoneNumberId } = env;
  if (!accessToken || !phoneNumberId || !await flagReleasedOrFailed(env.FLAGS, supportInboxFlag)) return undefined;
  const warn = (event: string, details: object) => console.warn(JSON.stringify({ severity: "WARNING", event, ...eventOrigin(env), correlationId, outcome: "failed", ...details }));
  async function announce(notice: SupportNotice) {
    try {
      const mails = supportInboxMails(notice, env.PUBLIC_APP_ORIGIN, await readAdministratorEmails(accounts));
      const results = await Promise.allSettled(mails.map(mail => sendMail(mail, { afterResponse: waitUntil !== undefined })));
      const failures = results.flatMap(result => result.status === "rejected" ? [result.reason as unknown] : []);
      if (failures.length > 0) warn("support_inbox_notice_failed", { count: failures.length, causeCode: noticeCause(failures) });
    }
    catch (error) {
      warn("support_inbox_notice_failed", { causeCode: noticeCause([error]) });
    }
  }
  return createSupportInbox({
    store: createSupportInboxStore(accounts, randomUUID), now: Date.now,
    send: createWhatsappSender({ accessToken, phoneNumberId, request: whatsappRequest ?? ((input, init) => fetch(input, init)), report: failure => warn("support_inbox_reply_failed", { stage: "send", ...failure }) }),
    notify: notice => afterResponse(waitUntil, announce(notice)),
  });
}

/**
 * Stores what a verified delivery brings to the inbox. A message with a claim code is left out whatever the claim release
 * says, because the Privacy Policy promises never to keep it. A failure throws, and Meta delivers again.
 */
export async function receiveInboxDelivery(payload: unknown, env: SupportInboxEnv, dependencies: SupportInboxDependencies) {
  const { messages, reports, unrecognized } = readInboxDelivery(payload, env.WHATSAPP_PHONE_NUMBER_ID);
  const kept = messages.filter(message => !carriesClaimCode(message.text));
  if (!kept.length && !reports.length && !unrecognized) return;
  const inbox = await releasedSupportInbox(env, dependencies);
  if (!inbox) return;
  const log = { ...eventOrigin(env), correlationId: dependencies.correlationId };
  if (unrecognized) console.warn(JSON.stringify({ severity: "WARNING", event: "support_inbox_delivery", ...log, outcome: "failed", reason: "unrecognized_payload" }));
  for (const message of kept) await inbox.receive(message);
  for (const { code, ...report } of reports) {
    if (report.status === "failed") console.warn(JSON.stringify({ severity: "WARNING", event: "support_inbox_reply_failed", ...log, outcome: "failed", stage: "delivery", ...(code === undefined ? {} : { code }) }));
    await inbox.report(report);
  }
  console.info(JSON.stringify({ event: "support_inbox_delivery", ...log, outcome: "completed", messages: kept.length, reports: reports.length }));
}
