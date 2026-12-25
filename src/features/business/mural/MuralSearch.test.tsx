// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MuralSearch } from "./MuralSearch";

const mocks = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() }, capture: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: mocks.capture } }));

beforeEach(() => {
  vi.useFakeTimers();
  window.history.replaceState(null, "", "/");
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const field = () => screen.getByRole<HTMLInputElement>("searchbox", { name: "Título" });
const search = (value: string, categoryId?: string) => (
  <>
    <h1 id="title">Título</h1>
    <MuralSearch labelledBy="title" search={value} {...(categoryId ? { categoryId } : {})} />
  </>
);
const type = (value: string) => fireEvent.change(field(), { target: { value } });
/** What the browser does once the result is on screen. */
const arrive = (address: string) => window.history.pushState(null, "", address);
const pause = () => act(() => vi.advanceTimersByTime(600));

test("one typing is one step of history and one event without the text", () => {
  render(search("", "saude"));
  type("den");
  expect(mocks.router.push).not.toHaveBeenCalled();
  type("dent");
  pause();
  expect(mocks.router.push).toHaveBeenCalledExactlyOnceWith("/?busca=dent&categoria=saude", { scroll: false });
  arrive("/?busca=dent&categoria=saude");
  type("dentista");
  pause();
  expect(mocks.router.push).toHaveBeenCalledTimes(1);
  expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith("/?busca=dentista&categoria=saude", { scroll: false });
  expect(mocks.capture).toHaveBeenCalledExactlyOnceWith("business_mural_searched", { source_surface: "home" });

  fireEvent.blur(field());
  type("dentista infantil");
  pause();
  expect(mocks.router.push).toHaveBeenCalledTimes(2);
});

test("erasing what was typed undoes the search instead of adding a step", () => {
  render(search(""));
  type("bolo");
  pause();
  arrive("/?busca=bolo");
  type("");
  pause();
  expect(mocks.router.back).toHaveBeenCalledOnce();
  expect(mocks.router.push).toHaveBeenCalledTimes(1);
});

test("typing on or erasing before the first result arrives keeps the starting page in history", () => {
  render(search(""));
  type("chuv");
  pause();
  type("chuveiro");
  pause();
  expect(mocks.router.push).toHaveBeenLastCalledWith("/?busca=chuveiro", { scroll: false });
  type("");
  pause();
  expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith("/", { scroll: false });
  expect(mocks.router.back).not.toHaveBeenCalled();
});

test("leaving the field searches at once, and Back shows the search it returns to", () => {
  const { rerender } = render(search("bolo"));
  type("dentista");
  fireEvent.blur(field());
  expect(mocks.router.push).toHaveBeenCalledExactlyOnceWith("/?busca=dentista", { scroll: false });
  rerender(search("dentista"));

  type("dentista infantil");
  fireEvent.popState(window);
  rerender(search("bolo"));
  expect(field().value).toBe("bolo");
  pause();
  expect(mocks.router.push).toHaveBeenCalledTimes(1);
});

test("an answer that arrives while the person types leaves the field alone", () => {
  const { rerender } = render(search(""));
  type("den");
  pause();
  type("dentis");
  rerender(search("den"));
  expect(field().value).toBe("dentis");
});

test("a return drawn before the browser reports it still shows the earlier search", () => {
  const { rerender } = render(search(""));
  type("bolo");
  pause();
  rerender(search("bolo"));
  rerender(search(""));
  expect(field().value).toBe("");
});

test("what was typed before the page was ready is searched, not erased", () => {
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(search(""));
  container.querySelector("input")!.value = "dentista";
  render(search(""), { container, hydrate: true });
  expect(field().value).toBe("dentista");
  pause();
  expect(mocks.router.push).toHaveBeenCalledExactlyOnceWith("/?busca=dentista", { scroll: false });
});

test("letters typed after Enter survive the answer and become the next step", () => {
  const { rerender } = render(search(""));
  type("dent");
  fireEvent.submit(screen.getByRole("search"));
  type("dentista");
  arrive("/?busca=dent");
  rerender(search("dent"));
  expect(field().value).toBe("dentista");
  pause();
  expect(mocks.router.push).toHaveBeenLastCalledWith("/?busca=dentista", { scroll: false });
});
