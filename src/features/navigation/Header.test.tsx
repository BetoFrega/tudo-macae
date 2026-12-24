// @vitest-environment jsdom
import type { ComponentProps, ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { expect, test, vi } from "vitest";
import Header from "./Header";

vi.mock("next/link", () => ({
  default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => <a {...props} data-prefetch={String(prefetch)} />,
}));
vi.mock("next/server", () => ({
  connection: () => new Promise<void>(() => {}),
}));
vi.mock("@/features/categories/actions/getCategories", () => ({
  getCategories: vi.fn(),
}));
vi.mock("./NavigationIntegration", () => ({
  ContextualNavigation: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./UserSidebar", () => ({ default: () => <button>Entrar</button> }));
vi.mock("@/features/business/BusinessCreationCta", () => ({
  BusinessCreationButton: ({ children }: { children: ReactNode }) => <button>{children}</button>,
}));

test("registration actions render in the initial header shell while live data is pending", () => {
  const container = document.createElement("div");
  container.innerHTML = renderToString(<Header />);
  const registration = [...container.querySelectorAll("header button")]
    .filter(button => button.textContent === "Cadastrar negócio ou serviço");
  expect(registration).toHaveLength(2);
});

test("links in the initial header shell never prefetch, because every page shows them", () => {
  const container = document.createElement("div");
  container.innerHTML = renderToString(<Header />);
  const links = [...container.querySelectorAll("header a")];
  expect(links.map(link => link.getAttribute("href"))).toEqual(expect.arrayContaining(["/", "/busca", "/negocios?origem=navigation"]));
  expect(links.filter(link => link.getAttribute("data-prefetch") !== "false")).toEqual([]);
});

test("the pending menu button already shows its icon, so the loaded one does not wrap the header", () => {
  const container = document.createElement("div");
  container.innerHTML = renderToString(<Header />);
  const pending = container.querySelector("button[aria-label='Carregando menu']");
  expect(pending?.querySelector("svg")).not.toBeNull();
  expect(pending?.textContent).toBe("Menu");
});
