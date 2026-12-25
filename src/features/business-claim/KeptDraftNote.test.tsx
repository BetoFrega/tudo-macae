// @vitest-environment jsdom
import { act, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { KeptDraftNote, RefusedRequestDraft } from "./KeptDraftNote";
import { copyDraftToSend, readSentDraft, usePageDraft } from "./pageDraft";

beforeEach(() => window.localStorage.clear());

const promise = /continua guardado neste aparelho/u;
const page = { description: "Texto de hoje", contacts: [{ number: "2227591234", isWhatsapp: false }] };
const preview = () => renderHook(() => usePageDraft("business", page)).result;

/** Sends the draft of the preview with a request and opens the page that shows the request. */
function send(request: string) {
  act(() => void copyDraftToSend("business", request));
  render(<KeptDraftNote businessId="business" request={request} />);
}

test("promises only the draft that the browser stored with this request", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "Cafés" }));
  render(<KeptDraftNote businessId="business" request="another" />);
  act(() => void copyDraftToSend("business", "first"));
  expect(screen.queryByText(promise)).not.toBeInTheDocument();

  render(<KeptDraftNote businessId="business" request="first" />);
  expect(screen.getByText(promise)).toBeVisible();
});

test("two requests from the same browser keep a draft each, and the preview starts over after each one", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "Cafés", photo: "data:," }));
  send("cafes");
  expect(draft.current.draft).toBeNull();

  act(() => draft.current.change({ description: "Bolos" }));
  send("bolos");

  expect(readSentDraft("business", "cafes")).toEqual({ request: "cafes", description: "Cafés", photo: "data:," });
  expect(readSentDraft("business", "bolos")).toEqual({ request: "bolos", description: "Bolos" });
});

test("a refused request gives its draft back to a preview that nobody used since", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "Cafés" }));
  send("refused");
  render(<RefusedRequestDraft businessId="business" request="refused" />);

  expect(draft.current.draft).toEqual({ description: "Cafés" });
  expect(readSentDraft("business", "refused")).toBeNull();
});

test("a refused request keeps its draft to itself once someone wrote in the preview, even if they erased it", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "Cafés" }));
  send("overtaken");
  act(() => draft.current.change({ description: "Bolos" }));
  render(<RefusedRequestDraft businessId="business" request="overtaken" />);
  expect(draft.current.draft).toEqual({ description: "Bolos" });

  act(() => draft.current.discard());
  render(<RefusedRequestDraft businessId="business" request="overtaken" />);
  expect(draft.current.draft).toBeNull();
  expect(readSentDraft("business", "overtaken")).toMatchObject({ description: "Cafés" });
});

test("a refusal leaves the preview empty after a later request emptied it", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "Cafés" }));
  send("earlier");
  act(() => draft.current.change({ description: "Bolos" }));
  send("later");
  render(<RefusedRequestDraft businessId="business" request="earlier" />);

  expect(draft.current.draft).toBeNull();
  expect(readSentDraft("business", "earlier")).toMatchObject({ description: "Cafés" });
});

test("what is written while the request is on its way stays in the preview", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "Cafés" }));
  act(() => void copyDraftToSend("business", "late"));
  act(() => draft.current.change({ description: "Bolos" }));
  render(<KeptDraftNote businessId="business" request="late" />);

  expect(readSentDraft("business", "late")).toEqual({ request: "late", description: "Cafés" });
  expect(draft.current.draft).toEqual({ description: "Bolos" });
});

test("a browser without room keeps the preview, and its last stored version, when it cannot store the copy of the request", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "Cafés" }));
  const refusal = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  act(() => draft.current.change({ description: "Cafés e bolos" }));
  send("no-room");
  refusal.mockRestore();

  expect(window.localStorage.getItem("tudo-macae:page-draft:v1:business")).toContain("Cafés");
  expect(readSentDraft("business", "no-room")).toBeNull();
  expect(draft.current.draft).toEqual({ description: "Cafés e bolos" });
  act(() => draft.current.discard());
});

test("a request keeps the description and phones the person removed", () => {
  const draft = preview();
  act(() => draft.current.change({ description: "", contacts: [] }));
  send("emptied");

  expect(readSentDraft("business", "emptied")).toEqual({ request: "emptied", description: "", contacts: [] });
});
