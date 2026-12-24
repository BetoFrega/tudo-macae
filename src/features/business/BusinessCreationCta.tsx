"use client";

import { useRouter } from "next/navigation";
import { BusinessCreationCta as View, BusinessCreationButton as ButtonView, BusinessReferralInvite as InviteView, businessPagePreviewPath, type BusinessCreationButtonProps, type BusinessCreationSurface, type BusinessReferralInviteProps } from "@tudomacae/advertiser-identity/discovery";
import type { ReactNode } from "react";
import { IdentityIntegration } from "@/integrations/advertiser-identity/IdentityIntegration";
import { useAuth } from "@/features/authentication/AuthContext";
import { useLoginModal } from "@/features/authentication/LoginModalContext";

interface PagePreviewRelease {
  /** Whether a visitor sees the page before the account. Read only at the click, so the button never waits for it to appear. */
  pagePreview?: Promise<boolean>;
}

function CreationIntegration({ children, surface, returnFocusTargetId, pagePreview }: PagePreviewRelease & { children: ReactNode; surface: BusinessCreationSurface; returnFocusTargetId?: string | undefined }) {
  const router = useRouter();
  const { afterSessionRead } = useAuth();
  const { openLoginModal } = useLoginModal();
  async function requestSignIn(continuation: () => void) {
    // React sends the page a thenable without `catch`; an interrupted page load rejects it.
    if (await Promise.resolve(pagePreview).catch(() => false)) router.push(businessPagePreviewPath(surface));
    else openLoginModal(continuation, undefined, "create-business", returnFocusTargetId ? document.getElementById(returnFocusTargetId) : undefined);
  }
  return (
    <IdentityIntegration commands={{ creationCta: {
      afterSessionRead,
      navigate: path => router.push(path),
      requestSignIn: continuation => void requestSignIn(continuation),
    } }}
    >
      {children}
    </IdentityIntegration>
  );
}

export function BusinessCreationCta({ pagePreview }: PagePreviewRelease) {
  return <CreationIntegration surface="catalog" {...(pagePreview ? { pagePreview } : {})}><View /></CreationIntegration>;
}

export function BusinessReferralInvite({ pagePreview, ...props }: BusinessReferralInviteProps & PagePreviewRelease) {
  return <CreationIntegration surface="referral" {...(pagePreview ? { pagePreview } : {})}><InviteView {...props} /></CreationIntegration>;
}

export function BusinessCreationButton({ returnFocusTargetId, pagePreview, ...props }: BusinessCreationButtonProps & PagePreviewRelease & { returnFocusTargetId?: string }) {
  return (
    <CreationIntegration surface={props.sourceSurface ?? "catalog"} returnFocusTargetId={returnFocusTargetId} {...(pagePreview ? { pagePreview } : {})}>
      <ButtonView {...props} />
    </CreationIntegration>
  );
}
