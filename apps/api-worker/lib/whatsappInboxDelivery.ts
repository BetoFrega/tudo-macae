import { z } from "zod";
import type { DeliveryReport, IncomingMessage, SupportMessageKind } from "@tudomacae/support-inbox";

const text = z.string().optional().catch(undefined);
const payloadSchema = z.object({ entry: z.array(z.object({ changes: z.array(z.object({ field: z.string(), value: z.unknown() })) })) });
const valueSchema = z.object({
  metadata: z.object({ phone_number_id: z.string() }),
  contacts: z.array(z.object({ wa_id: text, user_id: text, profile: z.object({ name: text }).optional().catch(undefined) })).default([]).catch([]),
  messages: z.array(z.unknown()).default([]), statuses: z.array(z.unknown()).default([]),
});
/** Meta omits `from` for a person it identifies only by its own id. */
const messageSchema = z.object({
  id: z.string().min(1), timestamp: z.string().regex(/^\d{1,12}$/u), type: z.string(), from: text, from_user_id: text,
}).loose().refine(message => message.from ?? message.from_user_id);
const statusSchema = z.object({
  id: z.string().min(1), status: z.string(), biz_opaque_callback_data: text,
  errors: z.array(z.object({ code: z.number() })).optional().catch(undefined),
});

const kinds = new Set<string>(["text", "image", "video", "audio", "sticker", "document", "location", "contacts"] satisfies SupportMessageKind[]);
/** A reaction or a change of number asks for no answer. */
const ignoredTypes = new Set(["reaction", "system"]);
/** A person who read or played a message also received it. */
const reportedStatuses: Partial<Record<string, DeliveryReport["status"]>> = { sent: "sent", delivered: "delivered", read: "delivered", played: "delivered", failed: "failed" };

const contentText = z.object({ body: text, caption: text }).catch({ body: undefined, caption: undefined });

type InboxDelivery = { messages: IncomingMessage[]; reports: Array<DeliveryReport & { code?: number }>; unrecognized: boolean };

function readMessage(value: unknown, contacts: z.infer<typeof valueSchema>["contacts"]): IncomingMessage | undefined {
  const { data } = messageSchema.safeParse(value);
  if (!data) return undefined;
  const contact = contacts.find(({ wa_id, user_id }) => (data.from_user_id && user_id === data.from_user_id) || (data.from && wa_id === data.from));
  const content = contentText.parse(data[data.type]);
  return {
    whatsappId: data.id, at: Number(data.timestamp) * 1000, contact: { number: data.from, userId: data.from_user_id }, name: contact?.profile?.name?.trim() || undefined,
    kind: kinds.has(data.type) ? data.type as SupportMessageKind : "other", text: content.body ?? content.caption ?? "",
  };
}

const isIgnored = (value: unknown) => ignoredTypes.has(z.object({ type: z.string() }).safeParse(value).data?.type ?? "");

/** What a verified delivery to our number brings to the inbox: messages, and what became of the replies we sent. */
export function readInboxDelivery(payload: unknown, phoneNumberId: string): InboxDelivery {
  const values = (payloadSchema.safeParse(payload).data?.entry ?? []).flatMap(entry => entry.changes).filter(change => change.field === "messages")
    .map(change => valueSchema.safeParse(change.value).data).filter(value => value?.metadata.phone_number_id === phoneNumberId);
  const received = values.flatMap(value => value!.messages.filter(message => !isIgnored(message)).map(message => readMessage(message, value!.contacts)));
  const statuses = values.flatMap(value => value!.statuses).map(value => statusSchema.safeParse(value).data);
  const reports = statuses.flatMap((data) => {
    const status = data && reportedStatuses[data.status];
    const code = data?.errors?.[0]?.code;
    return status ? [{ whatsappId: data.id, replyId: data.biz_opaque_callback_data, status, ...(code === undefined ? {} : { code }) }] : [];
  });
  const messages = received.filter(message => message !== undefined);
  return { messages, reports, unrecognized: messages.length < received.length || statuses.includes(undefined) };
}
