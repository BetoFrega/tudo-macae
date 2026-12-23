// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { AdminAdList } from "./AdminAdList";

const ads = [
  {
    id: "active-ad",
    title: "Anúncio ativo",
    slug: "anuncio-ativo",
    status: "active" as const,
    createdAt: Date.UTC(2026, 9, 8),
    categoryName: "Empregos",
    subcategoryName: "Vagas",
    advertiser: { id: "padaria", title: "Padaria Sol" },
    ownerEmail: "ana@example.com",
    phones: ["22999999997"],
  },
  {
    id: "paused-ad",
    title: "Anúncio pausado",
    slug: "anuncio-pausado",
    status: "paused" as const,
    createdAt: Date.UTC(2026, 9, 8),
    categoryName: "Serviços",
    subcategoryName: "Reparos",
    advertiser: undefined,
    ownerEmail: undefined,
    phones: [],
  },
];

describe("AdminAdList", () => {
  test("cada anúncio leva a quem publicou, ao dono e ao telefone", () => {
    render(<AdminAdList ads={ads} />);

    expect(screen.getByRole("link", { name: "Padaria Sol" })).toHaveAttribute("href", "/admin/perfis/padaria");
    expect(screen.getByRole("link", { name: "ana@example.com" })).toHaveAttribute("href", "/admin/usuarios?busca=ana%40example.com");
    expect(screen.getByRole("link", { name: "(22) 99999-9997" })).toHaveAttribute("href", "tel:+5522999999997");
    expect(screen.getByRole("row", { name: /^Anúncio pausado/ })).toHaveTextContent("Perfil não encontradoConta não encontrada");
  });

  test("expõe o filtro selecionado e anuncia a quantidade exibida", async () => {
    render(<AdminAdList ads={ads} />);

    const filters = screen.getByRole("group", { name: "Filtrar anúncios" });
    expect(filters).toContainElement(screen.getByRole("button", { name: /^Todos/ }));

    expect(screen.getByRole("button", { name: /^Todos/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("status")).toHaveTextContent("2 anúncios exibidos");

    await userEvent.click(screen.getByRole("button", { name: /^Ativos/ }));

    expect(screen.getByRole("button", { name: /^Ativos/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("status")).toHaveTextContent("1 anúncio exibido");
    expect(screen.getByText("Anúncio ativo")).toBeInTheDocument();
    expect(screen.queryByText("Anúncio pausado")).not.toBeInTheDocument();
  });
});
