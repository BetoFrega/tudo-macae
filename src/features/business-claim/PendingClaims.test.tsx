// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { PendingClaimCount } from "@/features/business-claim/PendingClaimCount";
import { PendingClaimsPanel } from "@/features/business-claim/PendingClaimsPanel";

vi.mock("next/server", async importOriginal => ({ ...await importOriginal<typeof import("next/server")>(), connection: async () => {} }));
const listPending = vi.hoisted(() => vi.fn());
vi.mock("@/packages/classifieds-api/businessClaims", () => ({ businessClaims: { listPending } }));

const hour = 60 * 60 * 1000;
const claim = (id: string, age: number) => ({ id, responsibleName: `Pessoa ${id}`, submittedAt: Date.now() - age });

test("the panel lists every pending request, oldest first, with its wait and its own link", async () => {
  listPending.mockResolvedValue([
    { businessId: "cafe", title: "Café com Arte", claims: [claim("a", 50 * hour), claim("b", 2 * hour)] },
    { businessId: "oficina", title: "Oficina", claims: [claim("c", 5 * hour)], contest: { publishedPhones: [] } },
  ]);
  render(await PendingClaimsPanel());

  expect(screen.getAllByRole("listitem").map(item => item.textContent)).toEqual([
    "Café com ArtePedido de Pessoa a, há 2 dias",
    "OficinaContestação de Pessoa c, há 5 horas",
    "Café com ArtePedido de Pessoa b, há 2 horas",
  ]);
  expect(screen.getByRole("link", { name: "Oficina" })).toHaveAttribute("href", "/admin/reivindicacoes?pedido=c");
});

test("a long queue shows the five oldest and links to the rest", async () => {
  listPending.mockResolvedValue([{ businessId: "cafe", title: "Café", claims: Array.from({ length: 7 }, (_, index) => claim(String(index), index * hour)) }]);
  render(await PendingClaimsPanel());
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
  expect(screen.getByRole("link", { name: "Ver os 7 pedidos" })).toHaveAttribute("href", "/admin/reivindicacoes");
});

test("an empty queue and a failed read have their own messages", async () => {
  listPending.mockResolvedValue([]);
  const { unmount } = render(await PendingClaimsPanel());
  expect(screen.getByText("Nenhum pedido esperando decisão.")).toBeVisible();
  unmount();
  listPending.mockRejectedValue(new Error("unavailable"));
  render(await PendingClaimsPanel());
  expect(screen.getByText("Não foi possível carregar os pedidos agora.")).toBeVisible();
});

test("the menu counts requests, not Businesses, and stays quiet without a count", async () => {
  listPending.mockResolvedValue([{ claims: [claim("a", 1), claim("b", 1)] }, { claims: [claim("c", 1)] }]);
  const { container } = render(await PendingClaimCount());
  expect(container).toHaveTextContent("3 pedidos esperando decisão");
  listPending.mockResolvedValue([]);
  expect(render(await PendingClaimCount()).container).toBeEmptyDOMElement();
  listPending.mockRejectedValue(new Error("unavailable"));
  expect(render(await PendingClaimCount()).container).toBeEmptyDOMElement();
});
