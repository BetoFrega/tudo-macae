"use client";

import { useRouter } from "next/navigation";
import { BusinessCreationCta as View, BusinessCreationButton as ButtonView, BusinessReferralInvite as InviteView, businessPagePreviewPath, type BusinessCreationButtonProps, type BusinessCreationSurface, type BusinessReferralInviteProps } from "@tudomacae/advertiser-identity/discovery";
import { useEffect, useRef, type ReactNode } from "react";
import { IdentityIntegration } from "@/integrations/advertiser-identity/IdentityIntegration";
import { useAuth } from "@/features/authentication/AuthContext";
import { useLoginModal } from "@/features/authentication/LoginModalContext";

interface PagePreviewRelease {
  /** Whether a visitor sees the page before the account. Until it answers, the button asks for the account. */
  pagePreview?: Promise<boolean>;
}

function CreationIntegration({ children, surface, returnFocusTargetId, pagePreview }: PagePreviewRelease & { children: ReactNode; surface: BusinessCreationSurface; returnFocusTargetId?: string | undefined }) {
  const router = useRouter();
  const { afterSessionRead } = useAuth();
  const { openLoginModal } = useLoginModal();
  const previewReleased = useRef(false);
  const releasedAtClick = useRef(false);
  useEffect(() => {
    // React sends the page a thenable without `catch`; an interrupted page load rejects it.
    void Promise.resolve(pagePreview).catch(() => false).then(released => previewReleased.current = released === true);
  }, [pagePreview]);
  /** The click decides where a visitor goes, even when the release answers before the session does. */
  function actAfterSessionRead(action: (signedIn: boolean) => void) {
    releasedAtClick.current = previewReleased.current;
    afterSessionRead(action);
  }
  function requestSignIn(continuation: () => void) {
    if (releasedAtClick.current) router.push(businessPagePreviewPath(surface));
    else openLoginModal(continuation, undefined, "create-business", returnFocusTargetId ? document.getElementById(returnFocusTargetId) : undefined);
  }
  return (
    <IdentityIntegration commands={{ creationCta: {
      afterSessionRead: actAfterSessionRead,
      navigate: path => router.push(path),
      requestSignIn,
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
