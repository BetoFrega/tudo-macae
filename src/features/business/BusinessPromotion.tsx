"use client";

import type { ComponentProps } from "react";
import { BusinessPrintMaterials as Print, BusinessPromotionKit as Kit } from "@tudomacae/advertiser-identity/ui";
import { IdentityIntegration } from "@/integrations/advertiser-identity/IdentityIntegration";

export function BusinessPromotionKit(props: ComponentProps<typeof Kit>) {
  return <IdentityIntegration><Kit {...props} /></IdentityIntegration>;
}

export function BusinessPrintMaterials(props: ComponentProps<typeof Print>) {
  return <IdentityIntegration><Print {...props} /></IdentityIntegration>;
}
