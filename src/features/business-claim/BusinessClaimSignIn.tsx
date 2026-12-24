"use client";

import { useRouter } from "next/navigation";
import { Button } from "@tudomacae/react-primitives/button";
import { useLoginModal } from "@/features/authentication/LoginModalContext";

/** After sign-in the claim page renders again with the account's claim form, unless `onSignedIn` updates what the browser already holds. That one is for a person who has an account, so it opens on the login. */
export function BusinessClaimSignIn({ onSignedIn }: { onSignedIn?: () => void }) {
  const { openLoginModal } = useLoginModal();
  const router = useRouter();
  const signedIn = onSignedIn ?? (() => router.refresh());
  return (
    <Button type="button" wrap className="mt-4 min-h-11" onClick={event => openLoginModal(signedIn, undefined, onSignedIn ? undefined : "claim-business", event.currentTarget)}>
      {onSignedIn ? "Entrar na conta" : "Criar conta ou entrar"}
    </Button>
  );
}
