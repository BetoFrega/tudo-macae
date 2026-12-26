import { createHmac, randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import z from "zod";
import type { Miniflare } from "miniflare";
import type { SupportConversation, SupportConversationList } from "@tudomacae/support-inbox";
import { authenticationDatabase, emails, start, whatsappApi } from "./authenticationRuntimeHarness";

const origin = "http://authentication.test";
const seconds = (ago = 0) => String(Math.floor(Date.now() / 1000) - ago);

type Value = { contacts?: object[]; messages?: object[]; statuses?: object[] };
async function deliver(worker: Miniflare, value: Value) {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "account", changes: [{ field: "messages", value: { metadata: { phone_number_id: "100000000000001" }, ...value } }] }] });
  const signature = `sha256=${createHmac("sha256", "disposable-whatsapp-app-secret").update(body).digest("hex")}`;
  return (await worker.dispatchFetch(`${origin}/api/whatsapp/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": signature }, body })).status;
}
const ana = { wa_id: "5522999990000", user_id: "BR.ana", profile: { name: "Ana" } };
const fromAna = (text: string, message: object = {}) => ({ id: `wamid.${randomUUID()}`, timestamp: seconds(), type: "text", from: ana.wa_id, from_user_id: ana.user_id, text: { body: text }, ...message });

async function account(worker: Miniflare, email: string, claims: object) {
  const created = await worker.dispatchFetch(`${origin}/api/auth/sign-up/email`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ email, password: "abc123", name: "Bia" }) });
  const { id } = z.object({ user: z.object({ id: z.string() }) }).parse(await created.json()).user;
  await (await authenticationDatabase()).prepare("UPDATE user SET claims=?, name='Bia' WHERE id=?").bind(JSON.stringify(claims), id).run();
  const cookie = created.headers.getSetCookie().find(item => item.startsWith("session="))!.split(";")[0]!;
  async function call(name: string, input: object | undefined, mutation: boolean) {
    const query = mutation || !input ? "" : `?input=${encodeURIComponent(JSON.stringify(input))}`;
    const response = await worker.dispatchFetch(`${origin}/api/trpc/${name}${query}`, { method: mutation ? "POST" : "GET", headers: { "content-type": "application/json", origin, cookie }, ...(mutation ? { body: JSON.stringify(input) } : {}) });
    const answer = await response.json() as { result?: { data: unknown } };
    return { status: response.status, data: answer.result?.data };
  }
  return {
    id, read: (name: string, input?: object) => call(name, input, false), write: (name: string, input: object) => call(name, input, true),
    list: async () => (await call("supportConversations", undefined, false)).data as SupportConversationList,
    open: async (conversationId: string) => (await call("supportConversation", { conversationId }, false)).data as SupportConversation & { authors: Record<string, string> },
  };
}

test("a message is stored once, announced once, answered in WhatsApp and followed until it arrives", async () => {
  const worker = await start();
  const admin = await account(worker, "admin@example.com", { admin: true });
  const question = fromAna("Bom dia! Como anuncio?");

  for (let repeated = 0; repeated < 2; repeated++) expect(await deliver(worker, { contacts: [ana], messages: [question] })).toBe(200);
  expect(await deliver(worker, { contacts: [ana], messages: [fromAna("", { type: "image", text: undefined, image: { id: "1", caption: "Minha loja" } }), fromAna("", { type: "reaction" })] })).toBe(200);

  const { conversations: [summary] } = await admin.list();
  expect(summary).toMatchObject({ name: "Ana", number: ana.wa_id, waitingSince: Number(question.timestamp) * 1000, last: { kind: "image", text: "Minha loja" } });
  const { id } = summary!;
  const notices = emails.filter(mail => mail.to === "admin@example.com" && mail.text.includes(`${origin}/admin/mensagens/${id}`));
  expect(notices).toHaveLength(1);
  expect(notices[0]!.text).not.toMatch(/Ana|99999|anuncio/u);

  const conversation = await admin.open(id);
  expect(conversation.messages.map(message => message.text)).toEqual(["Bom dia! Como anuncio?", "Minha loja"]);
  whatsappApi.answer = { status: 200, body: { messages: [{ id: "wamid.reply" }] } };
  const reply = { conversationId: id, replyId: randomUUID(), text: "Oi, Ana! É grátis.", seenUntil: conversation.seenUntil };
  expect(await admin.write("replyToSupportConversation", reply)).toEqual({ status: 200, data: "sent" });
  expect(await admin.write("replyToSupportConversation", reply)).toEqual({ status: 200, data: "repeated" });
  expect(whatsappApi.requests).toEqual([{ url: "https://graph.facebook.com/v26.0/100000000000001/messages", authorization: "Bearer disposable-whatsapp-access-token",
    body: { messaging_product: "whatsapp", recipient_type: "individual", to: ana.wa_id, type: "text", text: { body: reply.text, preview_url: false }, biz_opaque_callback_data: reply.replyId } }]);
  expect((await admin.read("supportWaitingCount")).data).toBe(0);

  await deliver(worker, { statuses: [{ id: "wamid.reply", status: "read" }, { id: "wamid.reply", status: "sent" }] });
  const answered = await admin.open(id);
  expect(answered.messages.at(-1)).toMatchObject({ direction: "outgoing", status: "delivered", authorId: admin.id });
  expect(answered.authors).toEqual({ [admin.id]: "Bia" });
});

test("a failed delivery and a message the administrator had not seen keep the conversation waiting", async () => {
  const worker = await start();
  const admin = await account(worker, "admin@example.com", { admin: true });
  const sameSecond = { timestamp: seconds(60) };
  await deliver(worker, { contacts: [ana], messages: [fromAna("Oi", sameSecond)] });
  const [summary] = (await admin.list()).conversations;
  const seen = await admin.open(summary!.id);
  // WhatsApp dates messages to the second, so an unseen one can carry the same time.
  await deliver(worker, { contacts: [ana], messages: [fromAna("Ainda aí?", sameSecond)] });
  const waiting = async () => (await admin.read("supportWaitingCount")).data;

  await admin.write("settleSupportConversation", { conversationId: seen.id, seenUntil: seen.seenUntil });
  expect(await waiting()).toBe(1);
  const { seenUntil } = await admin.open(seen.id);
  await admin.write("settleSupportConversation", { conversationId: seen.id, seenUntil });
  expect(await waiting()).toBe(0);

  // Meta never answered the send, so its report finds the reply by our own id.
  whatsappApi.answer = { status: 500, body: {} };
  const replyId = randomUUID();
  expect((await admin.write("replyToSupportConversation", { conversationId: seen.id, replyId, text: "Oi!", seenUntil })).data).toBe("unconfirmed");
  emails.length = 0;
  await deliver(worker, { statuses: [{ id: "wamid.late", status: "sent", biz_opaque_callback_data: replyId }] });
  expect(await waiting()).toBe(0);
  await deliver(worker, { statuses: [{ id: "wamid.late", status: "failed", biz_opaque_callback_data: replyId, errors: [{ code: 131026 }] }] });
  expect((await admin.open(seen.id)).messages.at(-1)).toMatchObject({ status: "failed" });
  expect(await waiting()).toBe(1);
  expect(emails.map(mail => mail.to)).toEqual(["admin@example.com"]);

  whatsappApi.answer = { status: 400, body: { error: { code: 131047, message: "Re-engagement message" } } };
  expect((await admin.write("replyToSupportConversation", { conversationId: seen.id, replyId: randomUUID(), text: "Oi!", seenUntil })).data).toBe("window_closed");
});

test("a failure reported before Meta answers the send keeps the conversation waiting", async () => {
  const worker = await start();
  const admin = await account(worker, "admin@example.com", { admin: true });
  await deliver(worker, { contacts: [ana], messages: [fromAna("Oi")] });
  const { id, lastIncomingAt, seenUntil } = await admin.open((await admin.list()).conversations[0]!.id);
  const replyId = randomUUID();
  whatsappApi.answer = { status: 200, body: { messages: [{ id: "wamid.reply" }] } };
  whatsappApi.beforeAnswer = () => deliver(worker, { statuses: [{ id: "wamid.reply", status: "failed", biz_opaque_callback_data: replyId }] });

  await admin.write("replyToSupportConversation", { conversationId: id, replyId, text: "Oi!", seenUntil });
  expect(await admin.open(id)).toMatchObject({ waitingSince: lastIncomingAt, messages: [{}, { status: "failed" }] });
});

test("a delayed message keeps the newer number and name", async () => {
  const worker = await start();
  const admin = await account(worker, "admin@example.com", { admin: true });
  await deliver(worker, { contacts: [{ ...ana, wa_id: "5522988887777" }], messages: [fromAna("número novo", { from: "5522988887777" })] });
  await deliver(worker, { contacts: [{ ...ana, profile: { name: "Ana antiga" } }], messages: [fromAna("atrasada", { timestamp: seconds(600) })] });

  expect((await admin.list()).conversations).toMatchObject([{ number: "5522988887777", name: "Ana" }]);
});

test("people known by number, by WhatsApp's id or by both keep one conversation each, and a number that changed hands starts another", async () => {
  const worker = await start();
  const admin = await account(worker, "admin@example.com", { admin: true });
  await deliver(worker, { messages: [fromAna("1", { from_user_id: undefined })] });
  await deliver(worker, { contacts: [ana], messages: [fromAna("2")] });
  await deliver(worker, { contacts: [{ ...ana, wa_id: undefined }], messages: [fromAna("3", { from: undefined })] });
  await deliver(worker, { messages: [fromAna("de outra pessoa", { from_user_id: "BR.outra" })] });
  await deliver(worker, { messages: [fromAna("sem número", { from: undefined, from_user_id: "BR.semnumero" })] });

  const { conversations } = await admin.list();
  const texts = await Promise.all(conversations.map(async ({ id }) => (await admin.open(id)).messages.map(message => message.text)));
  expect(texts.sort()).toEqual([["1", "2", "3"], ["de outra pessoa"], ["sem número"]]);

  whatsappApi.answer = { status: 200, body: { messages: [{ id: "wamid.reply" }] } };
  const unnumbered = conversations.find(conversation => conversation.number === null)!;
  await admin.write("replyToSupportConversation", { conversationId: unnumbered.id, replyId: randomUUID(), text: "Oi!", seenUntil: Date.now() });
  expect(whatsappApi.requests.at(-1)!.body).toMatchObject({ recipient: "BR.semnumero" });
  expect(whatsappApi.requests.at(-1)!.body).not.toHaveProperty("to");
});

test("a message with a claim code is never stored, and a deleted conversation leaves nothing", async () => {
  const worker = await start();
  const admin = await account(worker, "admin@example.com", { admin: true });
  await deliver(worker, { contacts: [ana], messages: [fromAna("Quero assumir. TM-0123456789abcdef-01234567")] });
  expect(await admin.list()).toEqual({ conversations: [], more: false });

  await deliver(worker, { contacts: [ana], messages: [fromAna("Oi")] });
  const { conversations: [summary] } = await admin.list();
  expect((await admin.write("deleteSupportConversation", { conversationId: summary!.id })).status).toBe(200);
  const database = await authenticationDatabase();
  for (const table of ["support_conversation", "support_message"])
    expect(await database.prepare(`SELECT COUNT(*) AS total FROM ${table}`).first(), table).toEqual({ total: 0 });
  expect((await admin.read("supportConversation", { conversationId: summary!.id })).data).toBeNull();
});

test("only an administrator reads or changes a conversation (TDM-015 v1)", async () => {
  const worker = await start();
  await deliver(worker, { contacts: [ana], messages: [fromAna("Oi")] });
  const { id } = (await (await authenticationDatabase()).prepare("SELECT id FROM support_conversation").first<{ id: string }>())!;
  const editor = await account(worker, "editor@example.com", { editor: true });

  const seen = { conversationId: id, seenUntil: Date.now() };
  const answers = [
    await editor.read("supportConversations"), await editor.read("supportWaitingCount"), await editor.read("supportConversation", { conversationId: id }),
    await editor.write("replyToSupportConversation", { ...seen, replyId: randomUUID(), text: "Oi" }), await editor.write("settleSupportConversation", seen), await editor.write("deleteSupportConversation", { conversationId: id }),
  ];
  expect(answers.map(answer => answer.status)).toEqual([403, 403, 403, 403, 403, 403]);
  expect(whatsappApi.requests).toEqual([]);
  expect(await (await authenticationDatabase()).prepare("SELECT waitingSince IS NOT NULL AS waiting FROM support_conversation").first()).toEqual({ waiting: 1 });
});
