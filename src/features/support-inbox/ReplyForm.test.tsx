// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { ReplyForm } from "./ReplyForm";

const { replyToConversation, refresh } = vi.hoisted(() => ({ replyToConversation: vi.fn(), refresh: vi.fn() }));
vi.mock("./actions", () => ({ replyToConversation }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => vi.clearAllMocks());

async function send(text: string) {
  const user = userEvent.setup();
  render(<ReplyForm conversationId="conversation" seenUntil={1000} deadline="26/12/2026, 14:00" />);
  await user.type(screen.getByLabelText("Sua resposta"), text);
  const submit = () => user.click(screen.getByRole("button", { name: "Enviar resposta" }));
  await submit();
  return { submit, field: () => screen.getByLabelText<HTMLTextAreaElement>("Sua resposta").value, replyIds: () => replyToConversation.mock.calls.map(([input]) => (input as { replyId: string }).replyId) };
}

test("a reply without an answer is tried again as the same reply, so the person never receives it twice", async () => {
  replyToConversation.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ status: "sent" });
  const { submit, field, replyIds } = await send("Bom dia!");

  expect(await screen.findByRole("alert")).toHaveTextContent("não recebe a mesma resposta duas vezes");
  expect(screen.getByLabelText("Sua resposta")).toHaveAccessibleDescription(/Tente de novo/u);
  expect(field()).toBe("Bom dia!");
  await submit();
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Resposta enviada."));
  expect(field()).toBe("");
  expect(new Set(replyIds()).size).toBe(1);
  expect(replyToConversation).toHaveBeenLastCalledWith(expect.objectContaining({ conversationId: "conversation", text: "Bom dia!", seenUntil: 1000 }));
});

test("a refused reply keeps the text and the next try is a new reply", async () => {
  replyToConversation.mockResolvedValue({ status: "failed" });
  const { submit, field, replyIds } = await send("Bom dia!");

  expect(await screen.findByRole("alert")).toHaveTextContent("O WhatsApp recusou a resposta.");
  expect(field()).toBe("Bom dia!");
  await submit();
  await waitFor(() => expect(new Set(replyIds()).size).toBe(2));
});

test.each(["window_closed", "not_found"])("the reason and the text stay on screen after %s", async (status) => {
  replyToConversation.mockResolvedValue({ status });
  const { field } = await send("Bom dia!");

  expect(await screen.findByRole("alert")).not.toBeEmptyDOMElement();
  expect(field()).toBe("Bom dia!");
  expect(refresh).not.toHaveBeenCalled();
});
