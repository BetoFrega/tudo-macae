"use client";

import { useRouter } from "next/navigation";
import { BusinessCreationCta as View, BusinessCreationButton as ButtonView, BusinessReferralInvite as InviteView, type BusinessCreationButtonProps, type BusinessReferralInviteProps } from "@tudomacae/advertiser-identity/discovery";
import type { ReactNode } from "react";
import { IdentityIntegration } from "@/integrations/advertiser-identity/IdentityIntegration";
import { useAuth } from "@/features/authentication/AuthContext";
import { useLoginModal } from "@/features/authentication/LoginModalContext";

export function CreationIntegration({ children, returnFocusTargetId }: { children: ReactNode; returnFocusTargetId?: string | undefined }) {
  const router = useRouter();
  const { afterSessionRead } = useAuth();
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

export function BusinessReferralInvite(props: BusinessReferralInviteProps) {
  return <CreationIntegration><InviteView {...props} /></CreationIntegration>;
}

export function BusinessCreationButton({ returnFocusTargetId, ...props }: BusinessCreationButtonProps & { returnFocusTargetId?: string }) {
  return <CreationIntegration returnFocusTargetId={returnFocusTargetId}><ButtonView {...props} /></CreationIntegration>;
}
