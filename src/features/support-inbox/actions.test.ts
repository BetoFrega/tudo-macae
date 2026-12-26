import { beforeEach, expect, test, vi } from "vitest";
import { deleteConversation, replyToConversation, settleConversation } from "./actions";

const { currentUser, workerProcedure } = vi.hoisted(() => ({ currentUser: { value: null as { isAdmin: boolean } | null }, workerProcedure: vi.fn() }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: async () => currentUser.value }));
vi.mock("@/integrations/authentication/authority", () => ({ workerProcedure }));
vi.mock("next/navigation", () => ({
  unauthorized: () => {
    throw new Error("NEXT_UNAUTHORIZED");
  },
  forbidden: () => {
    throw new Error("NEXT_FORBIDDEN");
  },
}));

const seen = { conversationId: "conversation", seenUntil: 1000 };
const reply = { ...seen, replyId: "7f1f3a52-3c3c-4f0e-9a53-0d8a4f4ad001", text: "Bom dia!" };

beforeEach(() => vi.clearAllMocks());

test("nobody but an administrator reaches the API Worker", async () => {
  for (const [user, interrupt] of [[null, "NEXT_UNAUTHORIZED"], [{ isAdmin: false }, "NEXT_FORBIDDEN"]] as const) {
    currentUser.value = user;
    await expect(replyToConversation(reply)).rejects.toThrow(interrupt);
    await expect(settleConversation(seen)).rejects.toThrow(interrupt);
    await expect(deleteConversation("conversation")).rejects.toThrow(interrupt);
  }
  expect(workerProcedure).not.toHaveBeenCalled();
});

test("an invalid reply names the problem, and a failed call logs no content", async () => {
  currentUser.value = { isAdmin: true };
  expect(await replyToConversation({ ...reply, text: " " })).toEqual({ status: "invalid", message: "Escreva a resposta." });
  expect(workerProcedure).not.toHaveBeenCalled();

  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  workerProcedure.mockRejectedValue(new Error("Bom dia!"));
  expect(await replyToConversation(reply)).toEqual({ status: "unavailable" });
  expect(await deleteConversation("conversation")).toEqual({ success: false });
  expect(JSON.stringify(log.mock.calls)).toContain("support_inbox.failed");
  expect(JSON.stringify(log.mock.calls)).not.toContain("Bom dia!");
  log.mockRestore();
});
