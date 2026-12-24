import type { ComponentProps } from "react";
import { IdentityAppLink as Link } from "@/integrations/advertiser-identity/rendering";
import { ActivityAreaBusinessList as View } from "@tudomacae/advertiser-identity/presentation";
import { IdentityPublicImage as PublicImage } from "@/integrations/advertiser-identity/rendering";
import { IdentityIntegration } from "@/integrations/advertiser-identity/IdentityIntegration";

export function ActivityAreaBusinessList(props: Omit<ComponentProps<typeof View>, "Image" | "Link">) {
  return <IdentityIntegration><View {...props} Link={Link} Image={PublicImage} /></IdentityIntegration>;
}
