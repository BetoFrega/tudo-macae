// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import posthog from "@/integrations/analytics/posthog";
import { PublicOfferingCatalog } from "./PublicOfferingCatalog";
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: vi.fn() } }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
test("revocation clears a mounted section within the polling interval without repeated pageview events (TDM-090 v1)", async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn(async () => new Response("null", { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  const initial = { items: [{ id: "a", name: "Consulta", description: "Descrição", price: { mode: "on_request" as const } }] };
  const { rerender } = render(<PublicOfferingCatalog businessId="business" pagePath="/negocio/business" initial={initial} />);
  expect(screen.getByRole("heading", { name: "Consulta" })).toBeVisible();
  rerender(<PublicOfferingCatalog businessId="business" pagePath="/negocio/business" initial={initial} />);
  expect(posthog.capture).toHaveBeenCalledTimes(1);
  screen.getByRole("link", { name: "Link direto para o catálogo" }).focus();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(14999);
  });
  expect(fetcher).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(fetcher).toHaveBeenCalledWith("/api/negocios/business/catalogo", expect.objectContaining({ cache: "no-store" }));
  expect(screen.getByRole("status")).toHaveFocus();
  expect(screen.getByRole("status")).toHaveTextContent("Este catálogo não está disponível agora.");
  expect(screen.queryByRole("heading", { name: "Consulta" })).not.toBeInTheDocument();
});

test("hidden tabs stop polling and verify when visible again", async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn(async () => new Response("null", { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  let hidden = false;
  const original = Object.getOwnPropertyDescriptor(document, "hidden");
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  try {
    render(<PublicOfferingCatalog businessId="business" pagePath="/negocio/business" initial={{ items: [] }} />);
    hidden = true;
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(30000);
    });
    expect(fetcher).not.toHaveBeenCalled();
    hidden = false;
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
  finally {
    if (original) Object.defineProperty(document, "hidden", original);
    else Reflect.deleteProperty(document, "hidden");
  }
});

test.each(["success", "failure"])("a stale %s cannot overwrite a newer revocation after visibility changes", async (outcome) => {
  vi.useFakeTimers();
  let resolve!: (response: Response) => void;
  let reject!: (error: Error) => void;
  const older = new Promise<Response>((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  const fetcher = vi.fn().mockReturnValueOnce(older).mockResolvedValueOnce(new Response("null", { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  let hidden = false;
  const original = Object.getOwnPropertyDescriptor(document, "hidden");
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  const initial = { items: [{ id: "a", name: "Consulta", description: "", price: { mode: "on_request" as const } }] };
  try {
    render(<PublicOfferingCatalog businessId="business" pagePath="/negocio/business" initial={initial} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    await act(async () => {
      hidden = true;
      document.dispatchEvent(new Event("visibilitychange"));
      hidden = false;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent("Este catálogo não está disponível agora.");
    await act(async () => {
      if (outcome === "success") resolve(new Response(JSON.stringify(initial)));
      else reject(new Error("Late network failure"));
    });
    expect(screen.queryByRole("heading", { name: "Consulta" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Este catálogo não está disponível agora.");
  }
  finally {
    if (original) Object.defineProperty(document, "hidden", original);
    else Reflect.deleteProperty(document, "hidden");
  }
});

test("a visitor picks items, reviews the message and opens the Business's WhatsApp with it (TDM-014 v1)", () => {
  const initial = { items: [{ id: "a", name: "Bolo", description: "", price: { mode: "fixed" as const, cents: 4500 } }] };
  render(<PublicOfferingCatalog businessId="business" pagePath="/negocio/business" whatsapp="22999990000" initial={initial} />);
  expect(screen.queryByRole("button", { name: "Ver mensagem" })).not.toBeInTheDocument();
  const add = screen.getByRole("button", { name: "Adicionar um: Bolo" });
  fireEvent.click(add);
  fireEvent.click(add);
  fireEvent.click(screen.getByRole("button", { name: "Ver mensagem" }));
  expect(screen.getByRole("heading", { name: "Sua mensagem" })).toHaveFocus();
  fireEvent.change(screen.getByLabelText("Observação (opcional)"), { target: { value: "sábado" } });
  const link = screen.getByRole("link", { name: "Enviar pelo WhatsApp" });
  const url = new URL(link.getAttribute("href")!);
  expect(url.origin + url.pathname).toBe("https://wa.me/5522999990000");
  expect(url.searchParams.get("text")).toContain("2x Bolo");
  expect(url.searchParams.get("text")).toContain("Observação: sábado");
  fireEvent.click(link);
  expect(posthog.capture).toHaveBeenCalledWith("business_offering_interest_sent", { source: "business_page" });
  fireEvent.click(screen.getByRole("button", { name: "Tirar um: Bolo" }));
  fireEvent.click(screen.getByRole("button", { name: "Tirar um: Bolo" }));
  expect(screen.queryByRole("link", { name: "Enviar pelo WhatsApp" })).not.toBeInTheDocument();
});

test("a Business without WhatsApp only lists its items", () => {
  const initial = { items: [{ id: "a", name: "Bolo", description: "", price: { mode: "on_request" as const } }] };
  render(<PublicOfferingCatalog businessId="business" pagePath="/negocio/business" initial={initial} />);
  expect(screen.queryByRole("button", { name: "Adicionar um: Bolo" })).not.toBeInTheDocument();
});

test.each([
  ["a read that never arrives", () => Promise.reject(new DOMException("timeout", "TimeoutError"))],
  ["a server failure", async () => new Response("null", { status: 503 })],
])("%s keeps the list and the visitor's selection (TDM-090 v1)", async (_case, answer) => {
  vi.useFakeTimers();
  const fetcher = vi.fn(answer);
  vi.stubGlobal("fetch", fetcher);
  const initial = { items: [{ id: "a", name: "Bolo", description: "", price: { mode: "on_request" as const } }] };
  render(<PublicOfferingCatalog businessId="business" pagePath="/negocio/business" whatsapp="22999990000" initial={initial} />);
  fireEvent.click(screen.getByRole("button", { name: "Adicionar um: Bolo" }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(15000);
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("button", { name: "Tirar um: Bolo" })).toBeEnabled();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});
