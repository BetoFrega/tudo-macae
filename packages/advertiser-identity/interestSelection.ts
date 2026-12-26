import type { OfferingPrice } from "./offeringCatalog";
import { offeringPriceLabel } from "./offeringPresentation";

export const interestNoteMaxLength = 300;
export const interestQuantityMax = 99;

interface SelectableItem {
  id: string;
  name: string;
  price: OfferingPrice;
}

function totalLabel(chosen: { price: OfferingPrice; quantity: number }[]) {
  let cents = 0;
  let open = false;
  let priced = false;
  for (const { price, quantity } of chosen) {
    if (price.mode !== "on_request") {
      cents += price.cents * quantity;
      priced = true;
    }
    if (price.mode !== "fixed") open = true;
  }
  if (!priced) return "Sob consulta";
  return offeringPriceLabel({ mode: open ? "from" : "fixed", cents });
}

/** What an Interested Person chose from one catalog, and the message that expresses it. It confirms no order. */
export function interestSelection(items: SelectableItem[], quantities: Readonly<Record<string, number>>, note: string, pageUrl: string) {
  const chosen = items.flatMap((item) => {
    const quantity = quantities[item.id] ?? 0;
    return quantity > 0 ? [{ ...item, quantity }] : [];
  });
  const total = totalLabel(chosen);
  const message = [
    `Olá! Vi sua página no Tudo Macaé e tenho interesse em:`,
    "",
    ...chosen.map(item => `${item.quantity}x ${item.name} (${offeringPriceLabel(item.price)}${item.quantity > 1 && item.price.mode !== "on_request" ? " cada" : ""})`),
    "",
    `Total pelos preços da página: ${total}`,
    ...(note.trim() ? [`Observação: ${note.trim()}`] : []),
    "",
    pageUrl,
  ].join("\n");
  return { count: chosen.reduce((sum, item) => sum + item.quantity, 0), total, message };
}
