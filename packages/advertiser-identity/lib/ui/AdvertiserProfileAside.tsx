import { IdentityAvatar } from "./IdentityAvatar";
import { Button } from "@tudomacae/react-primitives/button";
import { Card, CardContent, CardHeader } from "@tudomacae/react-primitives/card";
import { AdvertiserContactList } from "./AdvertiserContactList";
import { PublicInformationNotice } from "./PublicInformationNotice";
import { presentAdText } from "@tudomacae/ads/adText";
import { User } from "lucide-react";
import type { IdentityLink } from "./rendering";
import React from "react";
import { businessCanonicalPath } from "../../businessPresentation";
import type { IdentityImage } from "./rendering";

import type { PublicAdvertiserProfileData } from "../../model";
import type { BusinessPublicData } from "../../business";

export function AdvertiserProfileAside({ profile, business, adId, sourcePath, Link, Image }: {
  profile: PublicAdvertiserProfileData | null;
  business: BusinessPublicData | null;
  adId: string;
  sourcePath: string;
  Link: IdentityLink;
  Image: IdentityImage;
}) {
  if (!profile) {
    return null;
  }

  const title = profile.title || "Anunciante sem nome";

  return (
    <Card className="border-primary/20 bg-muted/5" role="complementary">
      <CardHeader>
        <h2 className="text-lg font-semibold">Quem anuncia</h2>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex flex-wrap items-center gap-4">
          <IdentityAvatar
            Image={Image}
            src={profile.photoURL}
            alt={title}
            width={64}
            height={64}
            imageClassName="aspect-square size-full object-cover"
            className="
              size-[min(4rem,64px)] border-2 border-background shadow-sm
            "
            fallback={(
              <User className="size-[min(2rem,32px)] text-muted-foreground" />
            )}
          />
          <div className="min-w-0 flex-1 basis-20 wrap-anywhere">
            <h3 className="text-lg font-semibold">{title}</h3>
            {profile.description && (
              <p className="line-clamp-2 text-sm text-muted-foreground">
                {presentAdText(profile.description)}
              </p>
            )}
          </div>
        </div>

        {profile.isClaimable && <PublicInformationNotice compact />}

        <div className="space-y-4 border-t pt-4">
          <AdvertiserContactList
            contacts={profile.contacts ?? []}
            sourcePath={sourcePath}
            prominent
            analytics={{ source: "ad", businessId: profile.id, adId }}
          />
        </div>

        {business && (
          <Link href={businessCanonicalPath(business)} className="block">
            <Button variant="outline" wrap className="w-full">
              Ver página do anunciante
            </Button>
          </Link>
        )}

      </CardContent>
    </Card>
  );
}
