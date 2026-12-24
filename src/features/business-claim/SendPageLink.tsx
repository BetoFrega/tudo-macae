"use client";

import posthog from "posthog-js";
import { businessShareMessage } from "@tudomacae/advertiser-identity/businessPresentation";
import { Button } from "@tudomacae/react-primitives/button";
import { WhatsAppIcon } from "@tudomacae/react-primitives/whatsapp-icon";
import { CANONICAL_APP_ORIGIN } from "../../../bin/appOrigin";

export function SendPageLink({ business }: { business: { id: string; title: string } }) {
  return (
    <Button
      asChild
      variant="outline"
      className="h-auto min-h-11 whitespace-normal"
    >
      <a
        href={`https://wa.me/?text=${encodeURIComponent(businessShareMessage(business, CANONICAL_APP_ORIGIN))}`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => posthog.capture("content_share_initiated", { content_kind: "business", content_id: business.id, share_method: "whatsapp" })}
      >
        <WhatsAppIcon aria-hidden="true" className="size-5" />
        Mandar o link pelo WhatsApp
      </a>
    </Button>
  );
}
