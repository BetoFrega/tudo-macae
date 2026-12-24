"use client";

import { useRouter } from "next/navigation";
import { Button } from "@tudomacae/react-primitives/button";
import { useLoginModal } from "@/features/authentication/LoginModalContext";

/** After sign-in the claim page renders again with the account's claim form; `onSignedIn` updates what the browser already holds. */
export function BusinessClaimSignIn({ onSignedIn }: { onSignedIn?: () => void }) {
  const { openLoginModal } = useLoginModal();
  const router = useRouter();
  const signedIn = () => {
    onSignedIn?.();
    router.refresh();
  };
  return (
    <Button type="button" className="mt-4 min-h-11" onClick={event => openLoginModal(signedIn, undefined, "claim-business", event.currentTarget)}>
      Criar conta ou entrar
    </Button>
  );
}
