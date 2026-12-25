"use client";

import posthog from "posthog-js";
import { operationalContext } from "@/lib/operationalContext";

type PublicationOperation = "create_page" | "read_page" | "send_photo";

/** `operationId` is the id the server received: the publication's, or the upload's when a photo is sent. */
export function reportPublicationFailure(error: unknown, operation: PublicationOperation, operationId: string) {
  const failure = {
    ...operationalContext(),
    service: "browser",
    outcome: "failed",
    operation,
    operationId,
    errorType: error instanceof Error ? error.name : "unknown",
    route: "/crie-sua-pagina/publicar",
  };
  console.error(JSON.stringify({ event: "business.page_preview.publication_failed", ...failure }));
  posthog.capture("business_page_preview_publication_failed", failure);
}
