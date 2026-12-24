// @vitest-environment jsdom
import { act, render, renderHook, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { KeptDraftNote } from "./KeptDraftNote";
import { usePageDraft } from "./pageDraft";

test("promises only a draft that the browser stored", () => {
  const { result } = renderHook(() => usePageDraft("business"));
  render(<KeptDraftNote businessId="business" />);
  vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  act(() => result.current.change({ description: "Cafés" }));
  expect(screen.queryByText(/continua guardado neste aparelho/u)).not.toBeInTheDocument();

  act(() => result.current.change({ description: "Cafés e bolos" }));
  expect(screen.getByText(/continua guardado neste aparelho/u)).toBeVisible();
});
