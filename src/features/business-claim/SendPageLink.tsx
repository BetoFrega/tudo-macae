"use client";

import posthog from "@/integrations/analytics/posthog";
import { businessShareMessage } from "@tudomacae/advertiser-identity/businessPresentation";
import { Button } from "@tudomacae/react-primitives/button";
import { WhatsAppIcon } from "@tudomacae/react-primitives/whatsapp-icon";
import { CANONICAL_APP_ORIGIN } from "../../../bin/appOrigin";

/** `ph-no-capture` keeps the message in the link out of autocapture; the explicit event carries only allowed fields. */
export function SendPageLink({ business }: { business: { id: string; title: string } }) {
  const { text, address } = businessShareMessage(business, CANONICAL_APP_ORIGIN);
  return (
    <Button
      asChild
      wrap
      variant="outline"
      className="ph-no-capture min-h-11"
    >
      <a
        href={`https://wa.me/?text=${encodeURIComponent(`${text}${address}`)}`}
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
