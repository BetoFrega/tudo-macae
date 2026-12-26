// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { usePageDraft, type PageDraft } from "./pageDraft";

const key = "tudo-macae:page-draft:v1:business";
beforeEach(() => window.localStorage.clear());

test.each<[string, PageDraft | null]>([
  ["erased", null],
  ["replaced by another draft", { id: "second", description: "Outra" }],
])("a photo that finishes after the draft was %s in another tab is dropped", async (_case, left) => {
  window.localStorage.setItem(key, JSON.stringify({ id: "first", description: "Bolos" }));
  const { result } = renderHook(() => usePageDraft("business"));
  let finish: (photo: string) => void = () => undefined;
  let chosen: Promise<void> | undefined;
  act(() => void (chosen = result.current.choosePhoto(new Promise(resolve => finish = resolve))));
  if (left) window.localStorage.setItem(key, JSON.stringify(left));
  else window.localStorage.removeItem(key);
  await act(async () => {
    finish("data:image/jpeg;base64,");
    await chosen;
  });
  expect(window.localStorage.getItem(key)).toBe(left && JSON.stringify(left));
});

test("a photo removed or chosen again in another tab wins over one still in preparation", async () => {
  window.localStorage.setItem(key, JSON.stringify({ id: "first", photo: "data:image/jpeg;base64,antiga" }));
  const [first, second] = [renderHook(() => usePageDraft("business")), renderHook(() => usePageDraft("business"))];
  const prepare = async (when: () => Promise<void> | void) => {
    let finish: (photo: string) => void = () => undefined;
    let chosen: Promise<void> | undefined;
    act(() => void (chosen = first.result.current.choosePhoto(new Promise(resolve => finish = resolve))));
    await act(when);
    await act(async () => {
      finish("data:image/jpeg;base64,atrasada");
      await chosen;
    });
  };

  await prepare(() => second.result.current.removePhoto());
  expect(first.result.current.draft?.photo).toBeUndefined();
  await prepare(() => second.result.current.choosePhoto(Promise.resolve("data:image/jpeg;base64,nova")));
  expect(first.result.current.draft?.photo).toBe("data:image/jpeg;base64,nova");
});

test("a photo that cannot be opened says nothing after another tab removed the photo", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  window.localStorage.setItem(key, JSON.stringify({ id: "first", photo: "data:image/jpeg;base64,antiga" }));
  const [first, second] = [renderHook(() => usePageDraft("business")), renderHook(() => usePageDraft("business"))];
  let fail: (reason: Error) => void = () => undefined;
  let chosen: Promise<void> | undefined;
  act(() => void (chosen = first.result.current.choosePhoto(new Promise((_, reject) => fail = reject))));
  act(() => second.result.current.removePhoto());
  await act(async () => {
    fail(new Error("Unreadable"));
    await chosen;
  });
  expect(first.result.current.photoError).toBeUndefined();
  expect(first.result.current.preparingPhoto).toBe(false);
});

test("a change the browser had no room for lasts only until another tab erases the draft", () => {
  window.localStorage.setItem(key, JSON.stringify({ id: "first", photo: "data:image/jpeg;base64,antiga" }));
  const { result } = renderHook(() => usePageDraft("business"));
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  act(() => result.current.change({ description: "Bolos" }));
  full.mockRestore();
  expect(result.current.draft).toMatchObject({ photo: "data:image/jpeg;base64,antiga", description: "Bolos" });
  expect(result.current.stored).toBe(false);

  window.localStorage.removeItem(key);
  expect(result.current.latest()).toBeNull();
  act(() => void window.dispatchEvent(new StorageEvent("storage")));
  expect(result.current.draft).toBeNull();
  expect(result.current.stored).toBe(true);
});

test("a draft the browser had no room for does not come back after another tab replaces it and erases the new one", () => {
  const { result } = renderHook(() => usePageDraft("business"));
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  act(() => result.current.change({ description: "Bolos" }));
  full.mockRestore();
  const other = JSON.stringify({ description: "Pães" });
  window.localStorage.setItem(key, other);
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key, newValue: other })));
  expect(result.current.draft).toEqual({ description: "Pães" });

  window.localStorage.removeItem(key);
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key, newValue: null })));
  expect(result.current.draft).toBeNull();
});
