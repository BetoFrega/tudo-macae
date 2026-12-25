// @vitest-environment jsdom
import { act, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { KeptDraftNote, RefusedRequestDraft } from "./KeptDraftNote";
import { discardSentDraft, readSentDraft, takeDraftToSend, usePageDraft } from "./pageDraft";

beforeEach(() => window.localStorage.clear());

const promise = /continua guardado neste aparelho/u;
const page = { description: "Texto de hoje", contacts: [{ number: "2227591234", isWhatsapp: false }] };
const preview = () => renderHook(() => usePageDraft("business", page)).result;

test("promises only a draft that the browser stored with this request", () => {
  const draft = preview();
  render(<KeptDraftNote businessId="business" request={7} />);
  const refusal = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  act(() => draft.current.change({ description: "Cafés" }));
  act(() => takeDraftToSend("business")(7));
  expect(readSentDraft("business", 7)).toMatchObject({ description: "Cafés" });
  expect(screen.queryByText(promise)).not.toBeInTheDocument();

  refusal.mockRestore();
  act(() => discardSentDraft("business", 7));
  act(() => draft.current.change({ description: "Bolos" }));
  act(() => takeDraftToSend("business")(8));
  expect(screen.queryByText(promise)).not.toBeInTheDocument();
  render(<KeptDraftNote businessId="business" request={8} />);
  expect(screen.getByText(promise)).toBeVisible();
});

test("two requests from the same browser keep a draft each, and the preview starts over after each one", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "Cafés", photo: "data:," }));
  act(() => takeDraftToSend("business")(6));
  expect(draft.current.draft).toBeNull();

  act(() => draft.current.change({ description: "Bolos" }));
  // The first request, sent again after its answer was lost, does not take what was written since.
  act(() => takeDraftToSend("business")(6));
  act(() => takeDraftToSend("business")(7));

  expect(readSentDraft("business", 6)).toEqual({ request: 6, description: "Cafés", photo: "data:," });
  expect(readSentDraft("business", 7)).toEqual({ request: 7, description: "Bolos" });
});

test("a refused request gives its draft back to the preview, unless something was written there since", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "Cafés" }));
  act(() => takeDraftToSend("business")(6));
  act(() => draft.current.change({ description: "Bolos" }));
  render(<RefusedRequestDraft businessId="business" request={6} />);
  expect(draft.current.draft).toEqual({ description: "Bolos" });
  expect(readSentDraft("business", 6)).toMatchObject({ description: "Cafés" });

  act(() => draft.current.discard());
  render(<RefusedRequestDraft businessId="business" request={6} />);
  expect(draft.current.draft).toEqual({ description: "Cafés" });
  expect(readSentDraft("business", 6)).toBeNull();
});

test("what is written while the request is on its way stays in the preview", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "Cafés" }));
  const keepWith = takeDraftToSend("business");
  act(() => draft.current.change({ description: "Bolos" }));
  act(() => keepWith(6));

  expect(readSentDraft("business", 6)).toEqual({ request: 6, description: "Cafés" });
  expect(draft.current.draft).toEqual({ description: "Bolos" });
});

test("a browser without room for the copy of the request keeps the stored draft in the preview", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "Cafés" }));
  const refusal = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  act(() => takeDraftToSend("business")(6));
  refusal.mockRestore();

  expect(window.localStorage.getItem("tudo-macae:page-draft:v1:business")).toContain("Cafés");
  expect(readSentDraft("business", 6)).toBeNull();
  expect(draft.current.draft).toEqual({ description: "Cafés" });
});

test("a request keeps the description and phones the person removed", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "", contacts: [] }));
  act(() => takeDraftToSend("business")(7));

  expect(readSentDraft("business", 7)).toEqual({ request: 7, description: "", contacts: [] });
});
