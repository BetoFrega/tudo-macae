import { Heart, UserRound } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { IdentityAvatar } from "@tudomacae/advertiser-identity/presentation";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { IdentityPublicImage } from "@/integrations/advertiser-identity/rendering";
import { businessReferralProgramVisible } from "@/integrations/advertiser-identity/businessReferralVisibility";
import { businessFavorites } from "@/packages/classifieds-api/businessFavorites";

export const metadata = { title: "Favoritos | Tudo Macaé" };

export default async function FavoritesPage() {
  if (!await businessReferralProgramVisible()) notFound();
  const favorites = await businessFavorites.listMine();
  return (
    <main className="
      container mx-auto max-w-3xl px-4 py-8
      sm:px-6 sm:py-10
    "
    >
      <h1 className="
        border-b pb-6 text-2xl/tight font-bold tracking-tight
        sm:text-3xl
      "
      >
        Favoritos
      </h1>
      {favorites.length === 0
        ? (
            <div className="mt-6 space-y-2">
              <p>Você ainda não favoritou nenhum negócio.</p>
              <p className="text-sm text-muted-foreground">
                Toque em
                {" "}
                <Heart aria-hidden="true" className="inline size-4" />
                {" "}
                Favoritar na página de um negócio para encontrá-lo aqui.
              </p>
              <Link
                href="/negocios"
                className="
                  inline-flex min-h-11 items-center font-medium text-primary
                  underline underline-offset-4
                "
              >
                Explorar negócios
              </Link>
            </div>
          )
        : (
            <ul aria-label="Negócios favoritos" className="divide-y">
              {favorites.map(business => (
                <li key={business.id} className="flex items-center gap-4 py-4">
                  <IdentityAvatar
                    Image={IdentityPublicImage}
                    src={business.photoURL}
                    alt=""
                    width={48}
                    height={48}
                    imageClassName="aspect-square size-full object-cover"
                    className="size-12 shrink-0 rounded-xl"
                    fallbackClassName="rounded-xl bg-primary/10 text-primary"
                    fallback={<UserRound aria-hidden="true" className="size-6" />}
                  />
                  <Link
                    href={businessCanonicalPath(business)}
                    className="
                      inline-flex min-h-11 min-w-0 items-center font-semibold
                      text-primary underline-offset-4
                      hover:underline
                    "
                  >
                    {business.title}
                  </Link>
                </li>
              ))}
            </ul>
          )}
    </main>
  );
}
