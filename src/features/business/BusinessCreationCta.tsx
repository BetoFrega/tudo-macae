"use client";

import { useRouter } from "next/navigation";
import { BusinessCreationCta as View, BusinessCreationButton as ButtonView, BusinessReferralInvite as InviteView, businessPagePreviewPath, type BusinessCreationButtonProps, type BusinessCreationSurface, type BusinessReferralInviteProps } from "@tudomacae/advertiser-identity/discovery";
import { useEffect, useRef, type ReactNode } from "react";
import { IdentityIntegration } from "@/integrations/advertiser-identity/IdentityIntegration";
import { useAuth } from "@/features/authentication/AuthContext";
import { useLoginModal } from "@/features/authentication/LoginModalContext";

export interface PagePreviewRelease {
  /** Whether a visitor sees the page before the account. Until it answers, the button asks for the account. */
  pagePreview?: Promise<boolean>;
}

interface CreationIntegrationProps extends PagePreviewRelease {
  children: ReactNode;
  surface: BusinessCreationSurface;
  returnFocusTargetId?: string | undefined;
  /** Hands the typed name to the preview, right before it opens. */
  namePreview?: (name: string) => void;
}

export function CreationIntegration({ children, surface, returnFocusTargetId, pagePreview, namePreview }: CreationIntegrationProps) {
  const router = useRouter();
  const { afterSessionRead } = useAuth();
  const { openLoginModal } = useLoginModal();
  const previewReleased = useRef(false);
  const releasedAtClick = useRef(false);
  useEffect(() => {
    let replaced = false;
    // React sends the page a thenable without `catch`; an interrupted page load rejects it.
    void Promise.resolve(pagePreview).catch(() => false).then((released) => {
      if (!replaced) previewReleased.current = released === true;
    });
    return () => {
      // Each render of the page brings its own answer, and an earlier one may be out of date.
      replaced = true;
      previewReleased.current = false;
    };
  }, [pagePreview]);
  /** The click decides where a visitor goes, even when the release answers before the session does. */
  function actAfterSessionRead(action: (signedIn: boolean) => void) {
    releasedAtClick.current = previewReleased.current;
    afterSessionRead(action);
  }
  function requestSignIn(continuation: () => void, name?: string) {
    if (releasedAtClick.current) {
      if (name) namePreview?.(name);
      router.push(businessPagePreviewPath(surface));
    }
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
