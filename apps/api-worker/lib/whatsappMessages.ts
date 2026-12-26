import { z } from "zod";
import type { ContactAddress, SendOutcome } from "@tudomacae/support-inbox";

const messagesUrl = (phoneNumberId: string) => `https://graph.facebook.com/v26.0/${phoneNumberId}/messages`;
/** The web client stops waiting after 5 seconds, so the outcome must be stored before that. */
const sendTimeoutMs = 3500;
/** Meta's code for a free-form message more than 24 hours after the person's last one. */
const windowClosedCode = 131047;

const accepted = z.object({ messages: z.array(z.object({ id: z.string().min(1) })).min(1) });
const refused = z.object({ error: z.object({ code: z.number() }) });

/** Meta's numeric code and the HTTP status, never the message, which may quote the number. */
export type SendFailure = { status?: number; code?: number; causeCode?: string };

type Reply = { to: ContactAddress; text: string; replyId: string };
const requestBody = ({ to, text, replyId }: Reply) => JSON.stringify({
  messaging_product: "whatsapp", recipient_type: "individual", ...(to.number ? { to: to.number } : { recipient: to.userId }),
  type: "text", text: { body: text, preview_url: false }, biz_opaque_callback_data: replyId,
});

/** Only an answer that refuses the message is a failure: with a server error or an unknown answer, the person may have received it. */
function refusalOutcome(status: number, code: number | undefined): SendOutcome {
  return status >= 400 && status < 500 ? { status: "failed", windowClosed: code === windowClosedCode } : { status: "unconfirmed" };
}

/** Sends a text through Meta's Cloud API. */
export function createWhatsappSender({ accessToken, phoneNumberId, request, report }: {
  accessToken: string; phoneNumberId: string; request: typeof fetch; report(failure: SendFailure): void;
}) {
  return async (reply: Reply): Promise<SendOutcome> => {
    try {
      const response = await request(messagesUrl(phoneNumberId), {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(sendTimeoutMs),
        headers: { "authorization": `Bearer ${accessToken}`, "content-type": "application/json" }, body: requestBody(reply),
      });
      const answer: unknown = await response.json().catch(() => undefined);
      const message = response.ok ? accepted.safeParse(answer).data?.messages[0] : undefined;
      if (message) return { status: "sent", whatsappId: message.id };
      const code = refused.safeParse(answer).data?.error.code;
      report({ status: response.status, ...(code === undefined ? {} : { code }) });
      return refusalOutcome(response.status, code);
    }
    catch (error) {
      report({ causeCode: error instanceof Error ? error.name : "unknown" });
      return { status: "unconfirmed" };
    }
  };
}
