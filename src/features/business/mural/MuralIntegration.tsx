"use client";

import { BusinessLink } from "@tudomacae/advertiser-identity/discovery";
import type { ComponentProps } from "react";
import { IdentityIntegration } from "@/integrations/advertiser-identity/IdentityIntegration";

export function MuralBusinessLink(props: Omit<ComponentProps<typeof BusinessLink>, "source">) {
  return <IdentityIntegration><BusinessLink {...props} source="home" /></IdentityIntegration>;
}
