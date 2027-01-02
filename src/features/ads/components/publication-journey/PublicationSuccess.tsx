import { CheckCircle2, Mail } from "lucide-react";
import Link from "next/link";
import { offerNoticePrice } from "@tudomacae/advertiser-identity/businessPromotion";
import { Button } from "@tudomacae/react-primitives/button";

export function PublicationSuccess({ published, title, offerNotice = false }: { published: { adId: string; slug: string }; title: string | undefined; offerNotice?: boolean }) {
  return (
    <section className="
      space-y-5 p-[min(1.25rem,20px)]
      sm:p-8
    "
    >
      <CheckCircle2 className="size-8 text-primary" aria-hidden="true" />
      <h2
        id="publication-success"
        tabIndex={-1}
        className="text-xl font-semibold"
      >
        Seu anúncio está publicado
      </h2>
      <p className="wrap-break-word">{title}</p>
      <Button asChild wrap><Link href={`/anuncio/${published.adId}/${published.slug}`}>Ver anúncio</Link></Button>
      {offerNotice && (
        <div className="space-y-3 rounded-lg border bg-secondary/40 p-4">
          <p className="flex items-center gap-2 font-semibold">
            <Mail aria-hidden="true" className="size-4 text-primary" />
            Conte para quem favoritou seu negócio
          </p>
          <p className="text-sm/relaxed">{`Mande um e-mail com este anúncio para quem favoritou você. Custa ${offerNoticePrice} pontos, 1 aviso por semana.`}</p>
          <Button asChild wrap variant="outline" className="min-h-11 w-full">
            <Link href={`/minha-conta/anuncios/${published.adId}/avisar`}>Avisar quem favoritou</Link>
          </Button>
        </div>
      )}
      <nav
        aria-label="Depois da publicação"
        className="flex flex-wrap gap-5 text-sm text-primary"
      >
        <Link
          href={`/anuncio/${published.adId}/editar`}
          className="underline underline-offset-4"
        >
          Editar anúncio
        </Link>
        <Link
          href="/minha-conta/anuncios"
          className="underline underline-offset-4"
        >
          Meus anúncios
        </Link>
      </nav>
      <p className="text-sm text-muted-foreground">Este link pode ser compartilhado e aberto por qualquer pessoa:</p>
      <Link
        href={`/anuncio/${published.adId}/${published.slug}`}
        className="
          block text-sm break-all text-primary underline underline-offset-4
        "
      >
        {`/anuncio/${published.adId}/${published.slug}`}
      </Link>
    </section>
  );
}
