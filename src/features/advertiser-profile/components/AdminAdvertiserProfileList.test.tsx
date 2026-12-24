// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { AdminAdvertiserProfileList, type AdminProfile } from "./AdminAdvertiserProfileList";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

const base = { claimable: false, trashed: false, hidden: false, phones: [], createdAt: Date.UTC(2026, 9, 8) };
const profiles: AdminProfile[] = [
  { ...base, id: "claimable", title: "Oficina Central", claimable: true, phones: ["2227591234"] },
  { ...base, id: "owned", title: "Padaria São João", owner: { email: "joana@example.com" } },
  { ...base, id: "person", title: "Pedro", owner: {} },
  { ...base, id: "trashed", title: "Mercado antigo", claimable: true, trashed: true },
];

const listedTitles = () => screen.getAllByRole("link", { name: "Editar" }).map(link => link.getAttribute("href")?.split("/").at(-1));

beforeEach(() => window.history.replaceState(null, "", "/admin/perfis"));

test.each([
  ["Todos (4)", ["claimable", "owned", "person", "trashed"]],
  ["Reivindicáveis (1)", ["claimable"]],
  ["Com dono (2)", ["owned", "person"]],
  ["Na lixeira (1)", ["trashed"]],
])("the filter %s lists only its profiles", async (filter, expected) => {
  render(<AdminAdvertiserProfileList profiles={profiles} />);
  await userEvent.click(screen.getByRole("button", { name: filter }));
  expect(listedTitles()).toEqual(expected);
});

test("says who owns each profile and links to its public page unless it is in the trash", () => {
  render(<AdminAdvertiserProfileList profiles={profiles} />);
  const row = (name: RegExp) => within(screen.getByRole("row", { name }));

  expect(row(/Oficina Central/u).getByText("Sem dono")).toBeInTheDocument();
  expect(row(/Oficina Central/u).getByRole("link", { name: "(22) 2759-1234" })).toBeInTheDocument();
  expect(row(/Padaria/u).getByRole("link", { name: "joana@example.com" })).toBeInTheDocument();
  expect(row(/Padaria/u).getByRole("link", { name: "Ver página de Padaria São João" })).toHaveAttribute("href", "/anunciante/owned");
  expect(row(/Pedro/u).getByText("Conta não encontrada")).toBeInTheDocument();
  expect(row(/Mercado antigo/u).queryByRole("link", { name: /Ver página/u })).not.toBeInTheDocument();
});

test.each([["oficina", "claimable"], ["joana@", "owned"], ["2759-1234", "claimable"]])("finds a profile by %j", async (query, id) => {
  render(<AdminAdvertiserProfileList profiles={profiles} />);
  await userEvent.type(screen.getByRole("searchbox"), query);
  expect(listedTitles()).toEqual([id]);
});

test("offers the hidden filter only once a profile is hidden", async () => {
  window.history.replaceState(null, "", "/admin/perfis?filtro=ocultos");
  const { unmount } = render(<AdminAdvertiserProfileList profiles={profiles} />);
  expect(screen.queryByRole("button", { name: /Ocultos/u })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Todos (4)" })).toHaveAttribute("aria-pressed", "true");
  unmount();

  render(<AdminAdvertiserProfileList profiles={[...profiles, { ...base, id: "hidden", title: "Bar oculto", hidden: true }]} />);
  expect(screen.getByRole("button", { name: "Ocultos (1)" })).toHaveAttribute("aria-pressed", "true");
  expect(listedTitles()).toEqual(["hidden"]);
});

test("offers the hidden filter, empty, when the only hidden profile is in the trash", () => {
  render(<AdminAdvertiserProfileList profiles={[{ ...base, id: "hidden", title: "Bar oculto", hidden: true, trashed: true }]} />);
  expect(screen.getByRole("button", { name: "Ocultos (0)" })).toBeInTheDocument();
});
