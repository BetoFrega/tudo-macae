"use client";

import posthog from "@/integrations/analytics/posthog";
import { operationalContext } from "@/lib/operationalContext";

type PublicationOperation = "create_page" | "read_page" | "send_photo";

/** `operationId` is the publication's, or the upload's when a photo is sent. `profileId` is the page's, once it exists: the only id its read receives. */
export function reportPublicationFailure(error: unknown, operation: PublicationOperation, ids: { operationId: string; profileId?: string }) {
  const failure = {
    ...operationalContext(),
    service: "browser",
    outcome: "failed",
    operation,
    ...ids,
    errorType: error instanceof Error ? error.name : "unknown",
    route: "/crie-sua-pagina/publicar",
  };
  console.error(JSON.stringify({ event: "business.page_preview.publication_failed", ...failure }));
  posthog.capture("business_page_preview_publication_failed", failure);
}
