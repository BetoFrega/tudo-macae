import type { Metadata } from "next";
import Link from "next/link";
import { revokeOffersConsent } from "@/features/offers-consent/actions";

const results = {
  ok: { title: "Pronto, você não vai mais receber ofertas", text: "Não enviaremos mais avisos de negócios que você favoritou. Se mudar de ideia, ligue de novo em Minha conta, Preferências." },
  desconhecido: { title: "Não encontramos este link", text: "Ele pode estar incompleto. Você também pode desligar as ofertas em Minha conta, Preferências." },
  indisponivel: { title: "Não deu para concluir agora", text: "Nada mudou. Tente de novo em alguns minutos." },
} as const;

function resultOf(resultado: string | string[] | undefined) {
  return typeof resultado === "string" && resultado in results ? results[resultado as keyof typeof results] : null;
}

export async function generateMetadata({ searchParams }: PageProps<"/ofertas/parar/[token]">): Promise<Metadata> {
  const { resultado } = await searchParams;
  return { title: `${resultOf(resultado)?.title ?? "Parar de receber ofertas"} | Tudo Macaé`, robots: { index: false, follow: false } };
}

/** Opening the link changes nothing: e-mail scanners follow links, so only the button revokes. It works whatever the release flag says. */
export default async function OffersUnsubscribePage({ params, searchParams }: PageProps<"/ofertas/parar/[token]">) {
  const { token } = await params;
  const { resultado } = await searchParams;
  const result = resultOf(resultado);
  return (
    <main className="
      container mx-auto max-w-xl px-4 py-8
      sm:py-12
    "
    >
      {/* The button's result replaces this text without a reload, so the region exists from the first render for screen readers to announce the change. */}
      <div role="status">
        <h1 className="text-2xl/tight font-semibold tracking-tight">{result?.title ?? "Parar de receber ofertas"}</h1>
        <p className="mt-4 text-muted-foreground">
          {result?.text ?? "Você recebe avisos de anúncios novos dos negócios que favoritou no Tudo Macaé. Confirme abaixo para não receber mais."}
        </p>
      </div>
      {result === null || resultado === "indisponivel"
        ? (
            <form
              action={revokeOffersConsent.bind(null, token)}
              className="mt-6"
            >
              <button
                type="submit"
                className="
                  inline-flex min-h-11 w-full items-center justify-center
                  rounded-md bg-primary px-4 font-medium text-primary-foreground
                  hover:bg-primary/90
                  sm:w-auto
                "
              >
                Não quero mais receber ofertas
              </button>
            </form>
          )
        : (
            <Link
              href="/"
              className="
                mt-6 inline-flex min-h-11 items-center text-primary underline
                underline-offset-4
              "
            >
              Ir para o Tudo Macaé
            </Link>
          )}
    </main>
  );
}
