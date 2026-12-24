// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { AdminAdList, type AdminAd } from "./AdminAdList";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

function makeAd(overrides: Partial<AdminAd> & { id: string }): AdminAd {
  return {
    title: overrides.id, slug: overrides.id, status: "active", createdAt: Date.UTC(2026, 9, 8),
    categoryName: "Empregos", subcategoryName: "Vagas", phones: [], ...overrides,
  };
}

const ads = [
  makeAd({
    id: "active-ad", title: "Anúncio ativo", slug: "anuncio-ativo", phones: ["22999991234"],
    advertiser: { id: "profile-1", title: "Padaria São João" }, owner: { email: "joana@example.com", name: "Joana" },
  }),
  makeAd({ id: "paused-ad", title: "Anúncio pausado", slug: "anuncio-pausado", status: "paused" }),
];

beforeEach(() => window.history.replaceState(null, "", "/admin/anuncios"));

describe("AdminAdList", () => {
  test("exposes the selected filter and announces how many Ads it found", async () => {
    render(<AdminAdList canModerate ads={ads} />);

    const filters = within(screen.getByRole("group", { name: "Filtrar anúncios" }));
    expect(filters.getByRole("button", { name: "Todos (2)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent("2 anúncios encontrados");

    await userEvent.click(filters.getByRole("button", { name: "Ativos (1)" }));

    expect(filters.getByRole("button", { name: "Ativos (1)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent("1 anúncio encontrado");
    expect(screen.getByText("Anúncio ativo")).toBeInTheDocument();
    expect(screen.queryByText("Anúncio pausado")).not.toBeInTheDocument();
  });

  test("offers the hidden filter only once an Ad is hidden", async () => {
    const { rerender } = render(<AdminAdList ads={ads} canModerate />);
    expect(screen.queryByRole("button", { name: /Ocultos/u })).not.toBeInTheDocument();

    rerender(<AdminAdList ads={ads.map((ad, index) => ({ ...ad, hidden: index === 0 }))} canModerate />);
    await userEvent.click(screen.getByRole("button", { name: "Ocultos (1)" }));
    expect(screen.getByRole("status")).toHaveTextContent("1 anúncio encontrado");
  });

  test("shows the public page, the advertiser, the owner and the contact of an Ad", () => {
    render(<AdminAdList canModerate ads={ads} />);

    const row = within(screen.getByRole("row", { name: /Anúncio ativo/u }));
    expect(row.getByRole("link", { name: "Anúncio ativo" })).toHaveAttribute("href", "/anuncio/active-ad/anuncio-ativo");
    expect(row.getByRole("link", { name: "Padaria São João" })).toHaveAttribute("href", "/admin/perfis/profile-1");
    expect(row.getByRole("link", { name: "joana@example.com" })).toHaveAttribute("href", "/admin/usuarios?busca=joana%40example.com");
    expect(row.getByRole("link", { name: "(22) 99999-1234" })).toHaveAttribute("href", "tel:22999991234");
  });

  test.each(["anuncio ativo", "sao joao", "joana@example.com", "99999-1234"])("finds an Ad by %j", async (query) => {
    render(<AdminAdList canModerate ads={ads} />);

    await userEvent.type(screen.getByRole("searchbox"), query);

    expect(screen.getByRole("status")).toHaveTextContent("1 anúncio encontrado");
    expect(screen.getByRole("link", { name: "Anúncio ativo" })).toBeInTheDocument();
  });

  test("restores the search and the filter from the address", async () => {
    window.history.replaceState(null, "", "/admin/anuncios?busca=anuncio&filtro=pausados");
    render(<AdminAdList canModerate ads={ads} />);

    expect(screen.getByRole("searchbox")).toHaveValue("anuncio");
    expect(screen.getByRole("status")).toHaveTextContent("1 anúncio encontrado");

    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.click(screen.getByRole("button", { name: /^Todos/u }));
    expect(window.location.search).toBe("");
  });

  test("follows a link that brings the list back with another search", async () => {
    const { rerender } = render(<AdminAdList canModerate ads={ads} />);
    await userEvent.type(screen.getByRole("searchbox"), "ativo");

    window.history.replaceState(null, "", "/admin/anuncios?busca=pausado");
    rerender(<AdminAdList canModerate ads={ads} />);

    expect(screen.getByRole("searchbox")).toHaveValue("pausado");
    expect(screen.getByRole("link", { name: "Anúncio pausado" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Anúncio ativo" })).not.toBeInTheDocument();
  });

  test("says when nothing matches", async () => {
    render(<AdminAdList canModerate ads={ads} />);
    await userEvent.type(screen.getByRole("searchbox"), "inexistente");

    expect(screen.getByRole("status")).toHaveTextContent("Nenhum anúncio encontrado.");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  test("shows a long list in parts and keeps the keyboard's place", async () => {
    render(<AdminAdList canModerate ads={Array.from({ length: 60 }, (_, index) => makeAd({ id: `ad-${index}` }))} />);
    expect(screen.getAllByRole("row")).toHaveLength(51);

    await userEvent.click(screen.getByRole("button", { name: "Mostrar mais" }));

    expect(screen.getAllByRole("row")).toHaveLength(61);
    expect(screen.getByText("Mostrando 60 de 60")).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Mostrar mais" })).not.toBeInTheDocument();
  });
});
