// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { PendingClaimsCount } from "./PendingClaimsCount";
import { PendingClaimsSummary } from "./PendingClaimsSummary";

const listPending = vi.hoisted(() => vi.fn());
vi.mock("next/server", async importOriginal => ({ ...await importOriginal<typeof import("next/server")>(), connection: async () => {} }));
vi.mock("@/packages/classifieds-api/businessClaims", () => ({ businessClaims: { listPending } }));

const hoursAgo = (hours: number) => ({ submittedAt: Date.now() - hours * 60 * 60 * 1000 });

beforeEach(() => {
  listPending.mockResolvedValue([
    { businessId: "padaria", title: "Padaria", claims: [hoursAgo(5), hoursAgo(72)] },
    { businessId: "oficina", title: "Oficina", claims: [hoursAgo(1)], contest: {} },
  ]);
});

test("the dashboard links each waiting request and says how long the oldest has waited", async () => {
  render(await PendingClaimsSummary());
  expect(screen.getByRole("link", { name: /Padaria.*2 pedidos, o primeiro enviado há 3 dias/u })).toHaveAttribute("href", "/admin/reivindicacoes#pedido-padaria");
  expect(screen.getByRole("link", { name: /Oficina.*Contestação enviada há 1 hora/u })).toBeVisible();
});

test("the menu counts requests, not Businesses", async () => {
  render(await PendingClaimsCount());
  expect(screen.getByText("pedidos esperam decisão")).toBeInTheDocument();
  expect(screen.getByText("3")).toBeInTheDocument();
});

test("an empty queue says so on the dashboard and leaves the menu clean", async () => {
  listPending.mockResolvedValue([]);
  render(await PendingClaimsSummary());
  expect(screen.getByRole("status")).toHaveTextContent("Nenhum pedido espera a sua decisão.");
  expect(await PendingClaimsCount()).toBeNull();
});

test("a failed read tells the dashboard and never breaks the menu", async () => {
  listPending.mockRejectedValue(new Error("offline"));
  render(await PendingClaimsSummary());
  expect(screen.getByRole("status")).toHaveTextContent("Não foi possível carregar os pedidos agora.");
  expect(await PendingClaimsCount()).toBeNull();
});
