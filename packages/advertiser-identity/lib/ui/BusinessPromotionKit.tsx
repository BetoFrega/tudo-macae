"use client";
import { useState } from "react";
import { Image as ImageIcon, Lock, Mail, Printer } from "lucide-react";
import { Button } from "@tudomacae/react-primitives/button";
import { businessPromotionMaterialCreatedEvent } from "../../businessAnalytics";
import { businessPromotionUrl, offerNoticePrice, promotionMaterials, promotionMaterialUnlocked } from "../../businessPromotion";
import { drawStoryArt, storySize } from "./storyArt";
import { useIdentityIntegrations } from "./context";

interface PromotedBusiness {
  id: string;
  title: string;
  description: string;
  whatsapp?: string;
}

async function storyFile(business: PromotedBusiness, host: string) {
  const canvas = document.createElement("canvas");
  canvas.width = storySize.width;
  canvas.height = storySize.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D unavailable");
  drawStoryArt(context, { ...business, host });
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Story image encoding failed");
  return new File([blob], "story-tudo-macae.png", { type: "image/png" });
}

function download(file: File) {
  const href = URL.createObjectURL(file);
  const anchor = Object.assign(document.createElement("a"), { href, download: file.name });
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/** Opens the share sheet, or downloads where the browser has none or refuses it; closing the sheet rejects with AbortError. */
async function deliver(file: File): Promise<"share" | "download"> {
  if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return "share";
    }
    catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
    }
  }
  download(file);
  return "download";
}

const countPoints = (points: number) => `${points} ${points === 1 ? "ponto" : "pontos"}`;

/** The points store: present only while its release is open. Spending lowers the balance, never the earned total or the levels above. */
function PointsStore({ earned, balance }: { earned: number; balance: number }) {
  const { Link } = useIdentityIntegrations();
  return (
    <div className="space-y-2 border-t pt-3 text-sm">
      <p className="flex items-center gap-2 font-semibold">
        <Mail aria-hidden="true" className="size-4 shrink-0 text-primary" />
        {`Saldo: ${countPoints(balance)}`}
      </p>
      <p className="text-muted-foreground">{`Conquistados: ${countPoints(earned)}`}</p>
      <p className="text-sm/relaxed">
        {`Avise por e-mail quem favoritou seu negócio quando você publicar um anúncio. Cada aviso custa ${offerNoticePrice} pontos, 1 por semana. Gastar pontos não bloqueia o material já liberado.`}
      </p>
      <Button
        asChild
        wrap
        variant="outline"
        className="min-h-11 w-full"
      >
        <Link href="/minha-conta/anuncios">Escolher anúncio para avisar</Link>
      </Button>
    </div>
  );
}

export function BusinessPromotionKit({ business, points, balance }: { business: PromotedBusiness; points: number; balance?: number | undefined }) {
  const { capture, Link, origin } = useIdentityIntegrations();
  const [notice, setNotice] = useState("");
  const storyUnlocked = promotionMaterialUnlocked("story", points);
  const printUnlocked = promotionMaterialUnlocked("print", points);

  async function createStory() {
    setNotice("");
    try {
      const file = await storyFile(business, new URL(origin).host);
      const link = businessPromotionUrl(origin, business, "story");
      await navigator.clipboard?.writeText(link).catch(() => undefined);
      const delivery = await deliver(file);
      const event = businessPromotionMaterialCreatedEvent({ businessId: business.id, material: "story", delivery });
      capture(event.name, event.properties);
      setNotice("Arte pronta. Copiamos o link da sua página: no story, use a figurinha de link e cole.");
    }
    catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setNotice("Não deu para criar a arte agora. Tente de novo.");
    }
  }

  return (
    <section
      aria-label={`Divulgação de ${business.title}`}
      className="space-y-3 rounded-md border p-[min(1rem,5vw)]"
    >
      <p className="font-semibold">Material de divulgação</p>
      <ul className="space-y-3 text-sm">
        {promotionMaterials.map((material) => {
          const unlocked = material.key === "story" ? storyUnlocked : printUnlocked;
          return (
            <li key={material.key} className="space-y-2">
              <p className="flex flex-wrap items-center gap-2">
                {unlocked
                  ? (material.key === "story"
                      ? (
                          <ImageIcon
                            aria-hidden="true"
                            className="size-4 shrink-0 text-primary"
                          />
                        )
                      : (
                          <Printer
                            aria-hidden="true"
                            className="size-4 shrink-0 text-primary"
                          />
                        ))
                  : (
                      <Lock
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                    )}
                <span className="min-w-0 flex-[1_1_4rem] wrap-anywhere">{material.label}</span>
                {!unlocked && <span className="ml-auto text-muted-foreground">{`Libera com ${material.points} pontos`}</span>}
              </p>
              {unlocked && material.key === "story" && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto min-h-11 w-full py-2 whitespace-normal"
                  onClick={() => void createStory()}
                >
                  Criar arte para story
                </Button>
              )}
              {unlocked && material.key === "print" && (
                <Button
                  asChild
                  variant="outline"
                  className="h-auto min-h-11 w-full py-2 whitespace-normal"
                >
                  <Link href={`/minha-conta/perfis/${business.id}/divulgacao`}>Abrir etiquetas e cardápio</Link>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {balance !== undefined && <PointsStore earned={points} balance={balance} />}
      <p
        role="status"
        aria-live="polite"
        className="
          text-sm/relaxed
          empty:hidden
        "
      >
        {notice}
      </p>
    </section>
  );
}
