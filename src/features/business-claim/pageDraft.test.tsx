// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";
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
  const chosen = result.current.choosePhoto(new Promise(resolve => finish = resolve));
  if (left) window.localStorage.setItem(key, JSON.stringify(left));
  else window.localStorage.removeItem(key);
  await act(async () => {
    finish("data:image/jpeg;base64,");
    await chosen;
  });
  expect(window.localStorage.getItem(key)).toBe(left && JSON.stringify(left));
});
