import Link from "next/link";
import type { ReactNode } from "react";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { Button } from "@tudomacae/react-primitives/button";
import { EditPublishedPage } from "@/features/business-page-preview/CreatedPage";
import { SendPageLink } from "@/features/business-claim/SendPageLink";
import { CompletionHeading } from "./CompletionHeading";

interface PreviewCompletionProps {
  business: { id: string; title: string };
  emailConfirmed: boolean;
  /** What the person may also do, when the referral program is on. */
  children?: ReactNode;
}

/** The end of the publication that started in the preview: the page is up, and nothing else is asked. */
export function PreviewCompletion({ business, emailConfirmed, children }: PreviewCompletionProps) {
  return (
    <main
      data-private-business-completion="true"
      className="container mx-auto max-w-xl space-y-8 px-[min(1rem,5vw)] py-10"
    >
      <div className="space-y-4 wrap-anywhere">
        <CompletionHeading>Sua página está no ar</CompletionHeading>
        <p className="text-lg/8">{`${business.title} já aparece no catálogo. Não falta mais nada para os clientes acharem você.`}</p>
        <div className="flex flex-col gap-3">
          <Button asChild wrap size="lg" className="min-h-12"><Link href={businessCanonicalPath(business)}>Ver minha página</Link></Button>
          <SendPageLink business={{ id: business.id, title: business.title }} />
          <EditPublishedPage id={business.id} />
        </div>
      </div>
      <section
        aria-labelledby="depois"
        className="space-y-4 border-t border-border pt-6"
      >
        <h2 id="depois" className="text-xl font-semibold">Se quiser, faça depois</h2>
        <p>Nada disto é obrigatório: sua página já está no ar.</p>
        {!emailConfirmed && <p>Para publicar anúncios, confirme antes o seu e-mail.</p>}
        {children}
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Link
            href="/minha-conta/perfis"
            className="
              inline-flex min-h-11 items-center font-medium text-primary
              underline underline-offset-4
            "
          >
            Meus negócios
          </Link>
          <Link
            href="/negocios"
            className="
              inline-flex min-h-11 items-center font-medium text-primary
              underline underline-offset-4
            "
          >
            Voltar ao catálogo
          </Link>
        </div>
      </section>
    </main>
  );
}
