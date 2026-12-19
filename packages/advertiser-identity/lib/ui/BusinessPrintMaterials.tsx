"use client";
import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@tudomacae/react-primitives/button";
import { businessPromotionMaterialCreatedEvent } from "../../businessAnalytics";
import { businessPromotionUrl } from "../../businessPromotion";
import { QrCode } from "./QrCode";
import { useIdentityIntegrations } from "./context";

type Material = "etiqueta" | "cardapio";
const labelsPerSheet = 12;
const printStyles = `@media print {
  @page { size: A4; margin: 10mm; }
  body * { visibility: hidden; }
  [data-print-area], [data-print-area] * { visibility: visible; }
  [data-print-area] { position: absolute; inset: 0 auto auto 0; width: 100%; }
}`;

export function BusinessPrintMaterials({ business, items }: {
  business: { id: string; title: string; whatsapp?: string };
  items: { name: string; price?: string }[];
}) {
  const { capture, origin } = useIdentityIntegrations();
  const [printing, setPrinting] = useState<Material | null>(null);
  const host = new URL(origin).host;

  useEffect(() => {
    if (!printing) return;
    const event = businessPromotionMaterialCreatedEvent({ businessId: business.id, material: printing, delivery: "print" });
    capture(event.name, event.properties);
    const reset = () => setPrinting(null);
    window.addEventListener("afterprint", reset, { once: true });
    window.print();
    return () => window.removeEventListener("afterprint", reset);
  }, [printing, business.id, capture]);

  // The browser's own print menu prints the labels; each button picks its sheet.
  const area = (material: Material) => (printing ?? "etiqueta") === material ? { "data-print-area": "" } : {};
  return (
    <div className="space-y-10">
      <style>{printStyles}</style>
      <section aria-labelledby="etiquetas" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="etiquetas" className="text-xl font-semibold">Etiquetas para embalagem</h2>
          <Button
            type="button"
            onClick={() => setPrinting("etiqueta")}
            className="min-h-11"
          >
            <Printer aria-hidden="true" />
            Imprimir etiquetas
          </Button>
        </div>
        <p className="text-sm/relaxed text-muted-foreground">Uma folha A4 com 12 etiquetas. Na hora de imprimir, você também pode salvar em PDF e mandar para a gráfica.</p>
        <div
          {...area("etiqueta")}
          className="grid grid-cols-3 gap-2 bg-white text-black"
        >
          {Array.from({ length: labelsPerSheet }, (_, index) => (
            <div
              key={index}
              className="
                flex flex-col items-center gap-1 rounded-md border border-dashed
                border-black/40 p-2 text-center
              "
            >
              <p className="
                line-clamp-2 text-[0.7rem]/tight font-bold wrap-anywhere
              "
              >
                {business.title}
              </p>
              <QrCode
                value={businessPromotionUrl(origin, business, "etiqueta")}
                label={`QR da página de ${business.title}`}
                className="aspect-square w-full max-w-28"
              />
              {business.whatsapp && (
                <p className="text-[0.6rem]/tight">
                  Peça pelo WhatsApp
                  <br />
                  <span className="font-semibold whitespace-nowrap">{business.whatsapp}</span>
                </p>
              )}
              <p className="text-[0.55rem]/tight text-black/70">{host}</p>
            </div>
          ))}
        </div>
      </section>
      <section aria-labelledby="cardapio" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="cardapio" className="text-xl font-semibold">Cardápio</h2>
          <Button
            type="button"
            onClick={() => setPrinting("cardapio")}
            className="min-h-11"
          >
            <Printer aria-hidden="true" />
            Imprimir cardápio
          </Button>
        </div>
        <div
          {...area("cardapio")}
          className="
            mx-auto max-w-xl space-y-6 rounded-md border bg-white p-8 text-black
          "
        >
          <h3 className="text-center text-3xl font-bold wrap-anywhere">{business.title}</h3>
          {items.length > 0
            ? (
                <ul className="divide-y divide-black/20">
                  {items.map(item => (
                    <li
                      key={item.name}
                      className="flex items-baseline justify-between gap-4 py-2"
                    >
                      <span className="wrap-anywhere">{item.name}</span>
                      {item.price && <span className="shrink-0 font-semibold">{item.price}</span>}
                    </li>
                  ))}
                </ul>
              )
            : <p className="text-center text-black/70">Publique seus produtos no Tudo Macaé para eles aparecerem aqui.</p>}
          <div className="flex items-center justify-center gap-4">
            <QrCode
              value={businessPromotionUrl(origin, business, "cardapio")}
              label={`QR da página de ${business.title}`}
              className="size-32 shrink-0"
            />
            <p className="text-sm/relaxed">
              Aponte a câmera para ver fotos e pedir
              {business.whatsapp && (
                <>
                  {" pelo WhatsApp "}
                  <span className="whitespace-nowrap">{business.whatsapp}</span>
                </>
              )}
              .
              <br />
              <span className="text-black/70">{host}</span>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
