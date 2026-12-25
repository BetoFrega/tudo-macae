// @vitest-environment jsdom
import { act, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { KeptDraftNote, RefusedRequestDraft } from "./KeptDraftNote";
import { tieDraftToRequest, usePageDraft } from "./pageDraft";

beforeEach(() => window.localStorage.clear());

const promise = /continua guardado neste aparelho/u;
const draftOf = (page?: Parameters<typeof usePageDraft>[1]) => renderHook(() => usePageDraft("business", page)).result;

test("promises only a draft that the browser stored", () => {
  const draft = draftOf();
  render(<KeptDraftNote businessId="business" request={7} />);
  const refusal = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  act(() => draft.current.change({ description: "Cafés", request: 7 }));
  expect(screen.queryByText(promise)).not.toBeInTheDocument();

  refusal.mockRestore();
  act(() => draft.current.change({ description: "Cafés e bolos" }));
  expect(screen.getByText(promise)).toBeVisible();
});

test.each([["no request", undefined], ["another request", 6]])("opening a request under review neither promises nor takes a draft tied to %s", (_, request) => {
  const draft = draftOf();
  act(() => draft.current.change({ description: "Cafés", request }));
  render(<KeptDraftNote businessId="business" request={7} />);

  expect(screen.queryByText(promise)).not.toBeInTheDocument();
  expect(draft.current.draft?.request).toBe(request);
});

test("a new request leaves a draft tied to another one, until that one is refused", () => {
  const draft = draftOf();
  act(() => draft.current.change({ description: "Cafés", request: 6 }));
  act(() => tieDraftToRequest("business", 7));
  expect(draft.current.draft?.request).toBe(6);

  render(<RefusedRequestDraft businessId="business" request={6} />);
  act(() => tieDraftToRequest("business", 7));
  expect(draft.current.draft).toMatchObject({ description: "Cafés", request: 7 });
});

test("a request keeps the description and phones the person removed", () => {
  const draft = draftOf({ description: "Texto de hoje", contacts: [{ number: "2227591234", isWhatsapp: false }] });
  act(() => draft.current.change({ description: "", contacts: [] }));
  act(() => tieDraftToRequest("business", 7));

  expect(draft.current.draft).toEqual({ description: "", contacts: [], request: 7 });
});
