// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { AdminAdvertiserProfileList, type AdminProfile } from "./AdminAdvertiserProfileList";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

const base = { claimable: false, trashed: false, phones: [], createdAt: Date.UTC(2026, 9, 8) };
const profiles: AdminProfile[] = [
  { ...base, id: "claimable", title: "Oficina Central", identityType: "business", claimable: true, phones: ["2227591234"] },
  { ...base, id: "owned", title: "Padaria São João", identityType: "business", owner: { email: "joana@example.com" } },
  { ...base, id: "person", title: "Pedro", identityType: "personal", owner: {} },
  { ...base, id: "trashed", title: "Mercado antigo", identityType: "business", claimable: true, trashed: true },
];

const listedTitles = () => screen.getAllByRole("link", { name: "Editar" }).map(link => link.getAttribute("href")?.split("/").at(-1));

beforeEach(() => window.history.replaceState(null, "", "/admin/perfis"));

test.each([
  ["Todos (4)", ["claimable", "owned", "person", "trashed"]],
  ["Reivindicáveis (1)", ["claimable"]],
  ["Negócios com dono (1)", ["owned"]],
  ["Pessoas (1)", ["person"]],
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
