"use client";

import { Heart } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import posthog from "@/integrations/analytics/posthog";
import { useState, useTransition } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { businessFavoriteEvent } from "@tudomacae/advertiser-identity/businessAnalytics";
import { useLoginModal } from "@/features/authentication/LoginModalContext";
import { setBusinessFavorite } from "./actions";

export function BusinessFavoriteButton({ businessId, signedIn, initialFavorited }: { businessId: string; signedIn: boolean; initialFavorited: boolean }) {
  const [favorited, setFavorited] = useState(initialFavorited);
  const [failure, setFailure] = useState("");
  const [hasSession, setHasSession] = useState(signedIn);
  const [pending, startTransition] = useTransition();
  const { openLoginModal } = useLoginModal();
  const router = useRouter();

  async function save(next: boolean) {
    const result = await setBusinessFavorite(businessId, next);
    // A stale session sends the next tap back through sign-in instead of repeating a save the server refuses.
    if (result.status === "signed-out") setHasSession(false);
    setFailure(result.status === "saved" ? "" : result.status === "signed-out" ? "Sua sessão terminou. Toque de novo para entrar." : "Não foi possível salvar o favorito. Tente de novo.");
    if (result.status !== "saved") return false;
    setFavorited(result.favorited);
    const event = businessFavoriteEvent({ businessId, favorited: result.favorited });
    posthog.capture(event.name, event.properties);
    return true;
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
          if (!hasSession) {
            // The visitor tapped Favoritar: once signed in, the favorite is saved and the page shows the account's state.
            // A failed save keeps this button mounted so its error stays visible; the next tap saves without a new sign-in.
            openLoginModal(() => startTransition(async () => {
              setHasSession(true);
              if (await save(!favorited)) router.refresh();
            }), undefined, "favorite-business", event.currentTarget);
            return;
          }
          startTransition(async () => {
            await save(!favorited);
          });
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
        {failure}
      </p>
    </div>
  );
}
