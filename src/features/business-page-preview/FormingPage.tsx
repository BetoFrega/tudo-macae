import { UserRound } from "lucide-react";
import { formatPhoneNumber } from "@tudomacae/advertiser-identity/phonePresentation";
import { PublicImage } from "@/integrations/public-images/PublicImage";
import type { useNewPageDraft } from "./newPageDraft";
import type { QuestionStep } from "./previewStep";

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

/** The answer in the field below stays on one line on a phone, so that typing does not push the field down. The others show whole. */
function lineClass(typing: boolean) {
  return typing ? "wrap-anywhere max-sm:truncate @max-[14rem]:whitespace-normal" : "wrap-anywhere";
}

function Line({ text, missing, typing = false }: { text: string; missing: string; typing?: boolean }) {
  return (
    <p className={`
      ${lineClass(typing)}
      text-sm
      ${text ? "" : "text-muted-foreground"}
    `}
    >
      {text || missing}
    </p>
  );
}

/** The page forming above the questions. */
export function FormingPage({ answers, step }: { answers: Answers; step: QuestionStep }) {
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
            ${lineClass(step === "nome")}
            font-bold
            ${title
      ? ""
      : `text-muted-foreground`}
          `}
          >
            {title || "Nome do seu negócio"}
          </p>
          <Line text={description} missing="O que você vende ou faz" typing={step === "o-que-faz"} />
          <Line text={formatPhoneNumber(phone)} missing="Seu contato" />
        </div>
      </div>
    </section>
  );
}
