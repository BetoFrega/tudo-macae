"use client";

import type { ComponentProps } from "react";
import { BusinessReferralLanding as Landing, BusinessReferralProgress as Progress } from "@tudomacae/advertiser-identity/discovery";
import { IdentityIntegration } from "@/integrations/advertiser-identity/IdentityIntegration";

export function BusinessReferralProgress(props: ComponentProps<typeof Progress>) {
  return <IdentityIntegration><Progress {...props} /></IdentityIntegration>;
}

export function BusinessReferralLanding() {
  return <IdentityIntegration><Landing /></IdentityIntegration>;
}
