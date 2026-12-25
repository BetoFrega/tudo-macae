import type { createSupportInbox } from "../index";

export async function run(module: { createSupportInbox: typeof createSupportInbox }) {
  const inbox = module.createSupportInbox({
    store: {
      receive: async () => "conversation", list: async () => [], countWaiting: async () => 0,
      read: async id => ({ conversation: { id, name: null, number: "5522999990000", lastIncomingAt: 1000, seenUntil: 1, lastMessageAt: 1000, waitingSince: 1000 }, userId: null, messages: [] }),
      startReply: async () => true, finishReply: async () => {}, report: async () => undefined, settle: async () => {}, delete: async () => {},
    },
    send: async () => ({ status: "sent", whatsappId: "wamid.reply" }), notify: async () => {}, now: () => 1000,
  });
  await inbox.receive({ whatsappId: "wamid.1", contact: { number: "5522999990000" }, kind: "text", text: "Oi", at: 1000 });
  await inbox.report({ whatsappId: "wamid.reply", status: "delivered" });
  await inbox.list();
  await inbox.read("conversation");
  await inbox.countWaiting();
  await inbox.reply({ conversationId: "conversation", replyId: "7f1f3a52-3c3c-4f0e-9a53-0d8a4f4ad001", text: "Bom dia!", seenUntil: 1 }, "admin");
  await inbox.settle("conversation", 1);
  await inbox.delete("conversation");
}
