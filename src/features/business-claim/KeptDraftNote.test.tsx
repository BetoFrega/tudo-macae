// @vitest-environment jsdom
import { act, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { KeptDraftNote, RefusedRequestDraft } from "./KeptDraftNote";
import { usePageDraft } from "./pageDraft";

beforeEach(() => window.localStorage.clear());

test("promises only a draft that the browser stored", () => {
  const { result } = renderHook(() => usePageDraft("business"));
  render(<KeptDraftNote businessId="business" request={7} />);
  const refusal = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  act(() => result.current.change({ description: "Cafés" }));
  expect(screen.queryByText(/continua guardado neste aparelho/u)).not.toBeInTheDocument();

  refusal.mockRestore();
  act(() => result.current.change({ description: "Cafés e bolos" }));
  expect(screen.getByText(/continua guardado neste aparelho/u)).toBeVisible();
});

test("a draft tied to someone else's request is neither promised nor taken over", () => {
  const { result } = renderHook(() => usePageDraft("business"));
  act(() => result.current.change({ description: "Cafés", request: 6 }));
  render(<KeptDraftNote businessId="business" request={7} />);

  expect(screen.queryByText(/continua guardado neste aparelho/u)).not.toBeInTheDocument();
  expect(result.current.draft?.request).toBe(6);
});

test("a draft of a refused request goes with the next one", () => {
  const { result } = renderHook(() => usePageDraft("business"));
  act(() => result.current.change({ description: "Cafés", request: 6 }));
  render(<RefusedRequestDraft businessId="business" request={6} />).unmount();
  render(<KeptDraftNote businessId="business" request={7} />);

  expect(screen.getByText(/continua guardado neste aparelho/u)).toBeVisible();
  expect(result.current.draft).toMatchObject({ description: "Cafés", request: 7 });
});

test("a request keeps the description and phones the person removed", () => {
  const { result } = renderHook(() => usePageDraft("business", { description: "Texto de hoje", contacts: [{ number: "2227591234", isWhatsapp: false }] }));
  act(() => result.current.change({ description: "", contacts: [] }));
  render(<KeptDraftNote businessId="business" request={7} />);

  expect(result.current.draft).toEqual({ description: "", contacts: [], request: 7 });
});
