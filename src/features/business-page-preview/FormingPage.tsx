import { UserRound } from "lucide-react";
import { formatPhoneNumber } from "@tudomacae/advertiser-identity/phonePresentation";
import { PublicImage } from "@/integrations/public-images/PublicImage";
import type { useNewPageDraft } from "./newPageDraft";

type Answers = ReturnType<typeof useNewPageDraft>["answer"];

/** The page so far, in words, for whoever does not see it forming. */
export function describePage({ title, description, phone, photo }: Answers) {
  return [
    `Sua página até agora. Nome: ${title || "falta responder"}.`,
    `O que vende ou faz: ${description || "ainda sem resposta"}.`,
    `Contato: ${phone ? formatPhoneNumber(phone) : "ainda sem resposta"}.`,
    photo ? "Com foto." : "Sem foto.",
  ].join(" ");
}

/** One line each, so the card stays short, until enlarged text would hide what the person wrote. */
const lineClass = "truncate @max-[14rem]:wrap-anywhere @max-[14rem]:whitespace-normal";

function Line({ text, missing }: { text: string; missing: string }) {
  return (
    <p className={`
      ${lineClass}
      text-sm
      @max-[14rem]:line-clamp-3
      ${text ? "" : "text-muted-foreground"}
    `}
    >
      {text || missing}
    </p>
  );
}

/** The page forming above the questions. Kept short so that the question and "Continuar" fit above a phone's keyboard. */
export function FormingPage({ answers }: { answers: Answers }) {
  const { title, description, phone, photo } = answers;
  return (
    <section
      aria-label="Prévia da sua página"
      className="
        @container rounded-xl border border-border bg-background p-2 shadow-sm
      "
    >
      <p className="sr-only">{describePage(answers)}</p>
      <div aria-hidden="true" className="flex flex-wrap items-center gap-2">
        {photo
          ? (
              <PublicImage
                src={photo}
                alt=""
                width={64}
                height={64}
                className="size-14 shrink-0 rounded-xl object-cover"
              />
            )
          : (
              <span className="
                grid size-14 shrink-0 place-items-center rounded-xl
                bg-primary/10 text-primary
              "
              >
                <UserRound className="size-8" />
              </span>
            )}
        <div className="min-w-0 flex-[1_1_9rem]">
          <p className={`
            ${lineClass}
            font-bold
            ${title
      ? ""
      : `text-muted-foreground`}
          `}
          >
            {title || "Nome do seu negócio"}
          </p>
          <Line text={description} missing="O que você vende ou faz" />
          <Line text={formatPhoneNumber(phone)} missing="Seu contato" />
        </div>
      </div>
    </section>
  );
}
