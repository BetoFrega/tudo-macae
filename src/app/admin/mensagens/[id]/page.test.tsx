// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { replyWindowMs } from "@tudomacae/support-inbox";
import { expect, test, vi } from "vitest";
import SupportConversationPage from "./page";

const { read } = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), notFound: vi.fn() }));
vi.mock("@/integrations/support-inbox/visibility", () => ({ supportInboxVisible: async () => true }));
vi.mock("@/features/support-inbox/supportInbox", () => ({ supportInbox: { read } }));
vi.mock("@/features/support-inbox/actions", () => ({}));

test("24 hours after the person's last message there is no way to answer", async () => {
  const at = Date.now() - replyWindowMs;
  read.mockResolvedValue({ readAt: at + replyWindowMs, value: { id: "c", name: "Caio", number: null, lastIncomingAt: at, seenUntil: 1, lastMessageAt: at, waitingSince: at, more: false, authors: {}, messages: [{ id: "m", at, text: "", direction: "incoming", kind: "audio" }] } });

  render(await SupportConversationPage({ params: Promise.resolve({ id: "c" }) }));

  expect(screen.getByRole("list", { name: "Mensagens" })).toHaveTextContent("Enviou um áudio");
  expect(screen.getByText(/esse prazo terminou/u)).toBeInTheDocument();
  expect(screen.queryByLabelText("Sua resposta")).not.toBeInTheDocument();
});
