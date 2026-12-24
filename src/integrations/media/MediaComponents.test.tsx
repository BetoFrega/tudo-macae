// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { MediaPicker } from "./MediaComponents";

vi.mock("@/features/media/createMedia", () => ({ createMedia: vi.fn() }));
vi.mock("@/features/media/actions/updateMedia", () => ({ updateMedia: vi.fn() }));
vi.mock("@/features/media/actions/getMediaOptions", () => ({
  getMediaOptionById: vi.fn(),
  getMediaOptions: async () => { throw new Error("provider credential detail"); },
}));
afterEach(() => vi.restoreAllMocks());

async function failedRead(url: string) {
  window.history.replaceState({}, "", url);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  render(
    <MediaPicker
      kind="article-image"
      onSelectAction={vi.fn()}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Escolher mídia" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível ler o acervo.");
  expect(log).toHaveBeenCalledTimes(1);
  return JSON.parse(String(log.mock.calls[0]?.[0])) as Record<string, unknown>;
}

test("composes the portable picker with bounded browser failure context and no private error text", async () => {
  const event = await failedRead("/redacao/materias/private-story-id?token=private");
  expect(event).toMatchObject({ event: "media.picker.read.failed", operation: "media.options.read",
    environment: expect.any(String), release: expect.any(String),
    route: "/redacao/materias/[id]", service: "browser", statusClass: "unknown", outcome: "error" });
  expect(event.executionId).toEqual(expect.stringMatching(/^[a-f0-9-]{36}$/iu));
  expect(JSON.stringify(event)).not.toContain("private-story-id");
  expect(JSON.stringify(event)).not.toContain("token=private");
  expect(JSON.stringify(event)).not.toContain("credential detail");
});

test("a failure while writing a new article names that page, not the edit route", async () => {
  expect(await failedRead("/redacao/materias/nova")).toMatchObject({ route: "/redacao/materias/nova" });
});
