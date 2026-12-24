// @vitest-environment jsdom
import type { MuralSelection } from "@tudomacae/advertiser-identity/businessMural";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type Link from "next/link";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MuralFilters } from "./MuralFilters";
import { MuralSearch } from "./MuralSearch";

const mocks = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("next/link", () => ({
  default: ({ onNavigate, onClick, href, children }: ComponentProps<typeof Link>) => (
    <a
      href={String(href)}
      onClick={(event) => {
        onClick?.(event);
        event.preventDefault();
        onNavigate?.({ preventDefault: () => {} });
      }}
    >
      {children}
    </a>
  ),
}));
vi.mock("posthog-js", () => ({ default: { capture: vi.fn() } }));

beforeEach(() => vi.stubGlobal("matchMedia", () => ({ matches: false })));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const categories = [{ id: "saude", name: "Saúde" }, { id: "casa", name: "Casa" }];
const mural = (selection: MuralSelection) => (
  <>
    <h1 id="title">Título</h1>
    <MuralSearch
      labelledBy="title"
      search={selection.search ?? ""}
      {...(selection.categoryId && !selection.subcategoryId ? { categoryId: selection.categoryId } : {})}
    />
    <MuralFilters categories={categories} selection={selection} />
  </>
);
const type = (value: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
const choose = (name: string) => fireEvent.click(screen.getByRole("link", { name }));
const addresses = () => mocks.router.push.mock.calls.map(([address]) => address as string);

test("a type chosen while a search loads opens after the search is in history", () => {
  const { rerender } = render(mural({}));
  type("bolo");
  choose("Casa");
  expect(addresses()).toEqual(["/?busca=bolo"]);
  rerender(mural({ search: "bolo" }));
  expect(addresses()).toEqual(["/?busca=bolo", "/?busca=bolo&categoria=casa"]);
  rerender(mural({ search: "bolo", categoryId: "casa" }));
  expect(addresses()).toHaveLength(2);
});

test("a search that leaves a nearby type keeps the category chosen meanwhile", () => {
  const { rerender } = render(mural({ categoryId: "saude", subcategoryId: "dentista" }));
  type("bolo");
  choose("Saúde");
  rerender(mural({ search: "bolo" }));
  expect(addresses()).toEqual(["/?busca=bolo", "/?busca=bolo&categoria=saude"]);
});

test.each<{ from: MuralSelection; chosen: string; answer: MuralSelection }>([
  { from: { categoryId: "saude", subcategoryId: "dentista" }, chosen: "Todos", answer: { search: "bolo" } },
  { from: { categoryId: "saude" }, chosen: "Saúde", answer: { search: "bolo", categoryId: "saude" } },
])("choosing $chosen adds no step when the search already opens it", ({ from, chosen, answer }) => {
  const { rerender } = render(mural(from));
  type("bolo");
  choose(chosen);
  rerender(mural(answer));
  expect(addresses()).toHaveLength(1);
});

test("going back before the answer drops the chosen type", () => {
  const { rerender } = render(mural({ categoryId: "saude" }));
  type("bolo");
  choose("Casa");
  rerender(mural({}));
  rerender(mural({ search: "bolo" }));
  expect(addresses()).toHaveLength(1);
});
