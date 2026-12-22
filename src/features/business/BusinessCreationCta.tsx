"use client";

import { useRouter } from "next/navigation";
import { BusinessCreationCta as View, BusinessCreationButton as ButtonView, type BusinessCreationButtonProps } from "@tudomacae/advertiser-identity/discovery";
import type { ReactNode } from "react";
import { IdentityIntegration } from "@/integrations/advertiser-identity/IdentityIntegration";
import { useAfterSessionRead } from "@/features/authentication/AuthContext";
import { useLoginModal } from "@/features/authentication/LoginModalContext";

function CreationIntegration({ children, returnFocusTargetId }: { children: ReactNode; returnFocusTargetId?: string | undefined }) {
  const router = useRouter();
  const afterSessionRead = useAfterSessionRead();
  const { openLoginModal } = useLoginModal();
  return (
    <IdentityIntegration commands={{ creationCta: {
      afterSessionRead,
      navigate: path => router.push(path),
      requestSignIn: continuation => openLoginModal(continuation, undefined, "create-business", returnFocusTargetId ? document.getElementById(returnFocusTargetId) : undefined),
    } }}
    >
      {children}
    </IdentityIntegration>
  );
}

export function BusinessCreationCta() {
  return <CreationIntegration><View /></CreationIntegration>;
}

export function BusinessCreationButton({ returnFocusTargetId, ...props }: BusinessCreationButtonProps & { returnFocusTargetId?: string }) {
  return <CreationIntegration returnFocusTargetId={returnFocusTargetId}><ButtonView {...props} /></CreationIntegration>;
}
