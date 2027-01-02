// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { promotedBusiness } from "../businessPromotion";
import { IdentityProvider, type IdentityIntegrations } from "../integration";
import { BusinessPrintMaterials, BusinessPromotionKit } from "../ui";

const business = promotedBusiness({
  id: "bolos-01", title: "Bolos da Ana", description: "Bolos caseiros por encomenda.",
  contacts: [{ number: "2227410000", isWhatsapp: false }, { number: "22999990000", isWhatsapp: true }],
});
const pageLink = "https://www.tudomacae.com.br/negocio/bolos-01/bolos-da-ana";

function renderWith(ui: React.ReactNode, capture = vi.fn()) {
  const integrations: IdentityIntegrations = {
    Link: props => <a {...props} />, Image: () => null, origin: "https://www.tudomacae.com.br",
    capture, readBusinesses: async () => ({ items: [] }), readClaimableBusinesses: async () => [], readPublicOfferings: async () => null,
  };
  render(<IdentityProvider integrations={integrations}>{ui}</IdentityProvider>);
  return capture;
}

afterEach(() => vi.unstubAllGlobals());

test("prints the first WhatsApp number, formatted", () => {
  expect(business).toEqual({ id: "bolos-01", title: "Bolos da Ana", description: "Bolos caseiros por encomenda.", whatsapp: "(22) 99999-0000" });
});

test("the welcome points unlock the story art and show how far the printed materials are", () => {
  renderWith(<BusinessPromotionKit business={business} points={10} />);
  const kit = screen.getByRole("region", { name: "Divulgação de Bolos da Ana" });

  expect(within(kit).getByRole("button", { name: "Criar arte para story" })).toBeVisible();
  expect(within(kit).getByText("Libera com 20 pontos")).toBeVisible();
  expect(within(kit).queryByRole("link", { name: "Abrir etiquetas e cardápio" })).toBeNull();
});

test("without points every material shows its price and nothing opens", () => {
  renderWith(<BusinessPromotionKit business={business} points={0} />);

  expect(screen.queryByRole("button", { name: "Criar arte para story" })).toBeNull();
  expect(screen.getByText("Libera com 10 pontos")).toBeVisible();
});

test("20 points open the labels and menu page of that Business", () => {
  renderWith(<BusinessPromotionKit business={business} points={20} />);

  expect(screen.getByRole("link", { name: "Abrir etiquetas e cardápio" })).toHaveAttribute("href", "/minha-conta/perfis/bolos-01/divulgacao");
});

/** Canvas, blob URLs and link clicks, none of which jsdom performs. */
function stubStoryBrowser() {
  const drawn: string[] = [];
  const context = new Proxy({}, {
    get: (_, key) => key === "measureText"
      ? () => ({ width: 10 })
      : (...args: unknown[]) => key === "fillText" && drawn.push(String(args[0])),
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(new Blob(["png"], { type: "image/png" })));
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:story", revokeObjectURL: () => undefined }));
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockReset().mockImplementation(() => undefined);
  return { drawn, click };
}

test("the story art downloads as an image and copies the tagged page link for the link sticker", async () => {
  const writeText = vi.fn(async () => undefined);
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  const { drawn, click } = stubStoryBrowser();
  const capture = renderWith(<BusinessPromotionKit business={business} points={10} />);

  await userEvent.click(screen.getByRole("button", { name: "Criar arte para story" }));

  expect(drawn).toEqual(expect.arrayContaining(["Bolos da Ana", "(22) 99999-0000", "www.tudomacae.com.br"]));
  expect(click).toHaveBeenCalledOnce();
  expect(writeText).toHaveBeenCalledWith(`${pageLink}?utm_source=story&utm_medium=link`);
  expect(capture).toHaveBeenCalledWith("business_promotion_material_created", { business_id: "bolos-01", material: "story", delivery: "download" });
  expect(screen.getByRole("status")).toHaveTextContent("Arte pronta. Copiamos o link da sua página");
});

/** The share sheet needs a recent tap, and drawing the art spends time between the tap and the request. */
test("a refused share sheet still delivers the story art, as a download", async () => {
  vi.stubGlobal("navigator", { ...navigator, clipboard: undefined, canShare: () => true, share: vi.fn().mockRejectedValue(new DOMException("Refused", "NotAllowedError")) });
  const { click } = stubStoryBrowser();
  const capture = renderWith(<BusinessPromotionKit business={business} points={10} />);

  await userEvent.click(screen.getByRole("button", { name: "Criar arte para story" }));

  expect(click).toHaveBeenCalledOnce();
  expect(capture).toHaveBeenCalledWith("business_promotion_material_created", { business_id: "bolos-01", material: "story", delivery: "download" });
  expect(screen.getByRole("status")).toHaveTextContent("Arte pronta.");
});

test("closing the share sheet downloads nothing", async () => {
  vi.stubGlobal("navigator", { ...navigator, clipboard: undefined, canShare: () => true, share: vi.fn().mockRejectedValue(new DOMException("Closed", "AbortError")) });
  const { click } = stubStoryBrowser();
  const capture = renderWith(<BusinessPromotionKit business={business} points={10} />);

  await userEvent.click(screen.getByRole("button", { name: "Criar arte para story" }));

  expect(click).not.toHaveBeenCalled();
  expect(capture).not.toHaveBeenCalled();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

test("the printed sheet has 12 labels and a menu, each QR pointing to the page and tagged by material", async () => {
  const print = vi.fn();
  vi.stubGlobal("print", print);
  const capture = renderWith(<BusinessPrintMaterials business={business} items={[{ name: "Bolo de cenoura", price: "R$ 40,00" }, { name: "Brigadeiro" }]} />);

  expect(within(screen.getByRole("region", { name: "Etiquetas para embalagem" })).getAllByText("(22) 99999-0000", { exact: true })).toHaveLength(12);
  expect(screen.getAllByRole("img", { name: "QR da página de Bolos da Ana" })).toHaveLength(13);
  expect(screen.getByText("Bolo de cenoura").closest("li")).toHaveTextContent("Bolo de cenoura" + "R$ 40,00");

  await userEvent.click(screen.getByRole("button", { name: "Imprimir cardápio" }));

  expect(print).toHaveBeenCalledOnce();
  expect(capture).toHaveBeenCalledWith("business_promotion_material_created", { business_id: "bolos-01", material: "cardapio", delivery: "print" });
});

test("the owner sees the earned total beside the available balance (TDM-088 v1)", () => {
  renderWith(<BusinessPromotionKit business={business} points={30} balance={20} />);

  expect(screen.getByText("Saldo: 20 pontos")).toBeVisible();
  expect(screen.getByText("Conquistados: 30 pontos")).toBeVisible();
});
