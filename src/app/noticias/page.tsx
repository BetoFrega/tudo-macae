import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { readPublicBlogPage } from "@/packages/editorial/publicBlogProduction";
import { editorialLeadImageUrl } from "@/integrations/public-images/editorial";
import { EditorialImage } from "@/integrations/public-images/EditorialImage";
import { MediaFigure } from "@tudomacae/media/figure";
import { formatSaoPauloDateTime } from "@tudomacae/civil-time";
import { createOpenGraph } from "@/lib/socialMetadata";

const title = "Blog | Tudo Macaé";
// Follows the list's grid columns below; from 640px the container has a fixed width per breakpoint.
// A phone with 2.5 or more device pixels per CSS pixel asks for 69% of the card, about two image pixels per CSS pixel: at
// density 3, a 390 px phone takes the 750 px cover and a 430 px phone the 828 px one. Page zoom raises a desktop's density
// and narrows its viewport, so without `pointer: coarse` a reader who zooms in would get a less detailed cover. A plain
// `vw` length here would drop the 384 px cover from the srcset, which density 1 desktops use.
const cardImageSizes = "(min-width: 1536px) 483px, (min-width: 1280px) 398px, (min-width: 1024px) 313px, (min-width: 768px) 354px, (min-width: 640px) 290px, (max-width: 480px) and (pointer: coarse) and (min-resolution: 2.5dppx) calc((100vw - 2rem) * 0.69), calc(100vw - 2rem)";
const description = "Registros e publicações do Tudo Macaé.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/noticias" },
  openGraph: createOpenGraph({ title, description, url: "/noticias" }),
};

export default async function BlogPage({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  await connection();
  const page = await readPublicBlogPage((await searchParams).cursor);
  const firstWithImage = page.items.find(article => article.lead);
  return (
    <main className="container mx-auto space-y-6 px-4 py-8">
      <h1 className="text-3xl font-bold">Blog</h1>
      {page.items.length === 0 && <p>Nenhum post nesta página.</p>}
      <ul className="
        grid gap-6
        sm:grid-cols-2
        lg:grid-cols-3
      "
      >
        {page.items.map((article) => {
          const { lead } = article;
          const href = `/noticia/${article.id}/${article.slug}`;
          return (
            <li key={article.id} className="overflow-hidden rounded-md border" data-testid="news-card">
              {lead && <MediaFigure caption={lead.caption} credit={lead.credit}><EditorialImage src={editorialLeadImageUrl(lead, `/noticia/${article.id}/midias/${lead.id}`)} alt={lead.alt} width={600} height={400} sizes={cardImageSizes} {...(article === firstWithImage ? { loading: "eager", fetchPriority: "high" } : {})} /></MediaFigure>}
              <div className="space-y-2 p-4">
                <h2>
                  <Link
                    href={href}
                    className="
                      inline-flex min-h-11 items-center text-lg font-semibold
                      underline
                    "
                  >
                    {article.title}
                  </Link>
                </h2>
                {article.publishedAt !== undefined && <p>{formatSaoPauloDateTime(article.publishedAt)}</p>}
              </div>
            </li>
          );
        })}
      </ul>
      {page.nextCursor && (
        <Link
          className="inline-flex min-h-11 items-center underline"
          href={`/noticias?cursor=${encodeURIComponent(page.nextCursor)}`}
        >
          Próxima página
        </Link>
      )}
    </main>
  );
}
