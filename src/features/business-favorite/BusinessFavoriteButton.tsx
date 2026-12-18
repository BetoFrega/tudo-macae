"use client";

import { Heart } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useState, useTransition } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { businessFavoriteEvent } from "@/features/business/businessAnalytics";
import { useLoginModal } from "@/features/authentication/LoginModalContext";
import { setBusinessFavorite } from "./actions";

export function BusinessFavoriteButton({ businessId, signedIn, initialFavorited }: { businessId: string; signedIn: boolean; initialFavorited: boolean }) {
  const [favorited, setFavorited] = useState(initialFavorited);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const { openLoginModal } = useLoginModal();
  const router = useRouter();

  async function save(next: boolean) {
    const result = await setBusinessFavorite(businessId, next);
    setFailed(result.status !== "saved");
    if (result.status !== "saved") return;
    setFavorited(result.favorited);
    const event = businessFavoriteEvent({ businessId, favorited: result.favorited });
    posthog.capture(event.name, event.properties);
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <Button
        type="button"
        variant="outline"
        aria-pressed={favorited}
        disabled={pending}
        className="min-h-11 min-w-11 gap-2"
        onClick={(event) => {
          if (!signedIn) {
            // The visitor tapped Favoritar: once signed in, the favorite is saved and the page shows the account's state.
            openLoginModal(() => startTransition(async () => {
              await save(true);
              router.refresh();
            }), undefined, "favorite-business", event.currentTarget);
            return;
          }
          startTransition(() => save(!favorited));
        }}
      >
        <Heart
          aria-hidden="true"
          className={favorited
            ? `fill-current text-primary`
            : ""}
        />
        {favorited ? "Favoritado" : "Favoritar"}
      </Button>
      {favorited && (
        <Link
          href="/minha-conta/favoritos"
          className="
            inline-flex min-h-11 items-center text-sm font-medium text-primary
            underline underline-offset-4
          "
        >
          Ver meus favoritos
        </Link>
      )}
      <p
        role="status"
        className="
          w-full text-sm text-destructive
          empty:hidden
        "
      >
        {failed ? "Não foi possível salvar o favorito. Tente de novo." : ""}
      </p>
    </div>
  );
}
