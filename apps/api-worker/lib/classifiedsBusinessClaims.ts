import { z } from "zod";
import { BusinessClaimError, createBusinessClaims, maxBusinessClaimPhotos, type BusinessClaimPhotoStore } from "@tudomacae/advertiser-identity/businessClaim";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { jsonValue } from "./db/classifiedsSupport";
import { createClassifiedsBusinessClaimStore } from "./db/classifiedsBusinessClaims";
import type { WhatsappClaimReviewReason } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import type { createClassifiedsWhatsappClaims } from "./classifiedsWhatsappClaims";
import { sha256 } from "./sha256";

const operationId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/u);
const reference = z.object({ businessId: z.string().min(1).max(128) });
// Photos travel as base64 in the JSON body; the domain checks their type and total size.
const photos = z.array(z.base64().max(2 * 1024 * 1024)).max(maxBusinessClaimPhotos + 1).transform(values => values.map(value => Uint8Array.from(atob(value), character => character.charCodeAt(0))));
const submission = reference.extend({ operationId, responsibleName: z.unknown(), cnpj: z.unknown().optional(), photos: photos.optional(), note: z.unknown().optional() });
const photoReference = reference.extend({ claimId: z.string().min(1).max(128), photoId: z.string().min(1).max(128) });
const review = reference.extend({
  operationId, claimId: z.string().min(1).max(128), expectedRevision: z.number().int().nonnegative(),
  outcome: z.unknown(), verification: z.unknown().optional(), reason: z.unknown().optional(),
});

/** Every operation requires a signed-in actor; listing and reviewing also require an administrator. */
export function createClassifiedsBusinessClaims(dependencies: {
  persistence: ClassifiedsPersistence; now(): number; newId(): string;
  claimed?: (event: { businessId: string; ownerId: string }) => void;
  notify?: Parameters<typeof createBusinessClaims>[0]["notify"];
  /** The WhatsApp path, offered beside the review. */
  whatsapp?: ReturnType<typeof createClassifiedsWhatsappClaims>;
  /** Absent while the Worker has no claim photo bucket; photo claims are then unavailable. */
  photos?: BusinessClaimPhotoStore | undefined;
  /** The `business-claim-photo` release decision; only an explicit `true` accepts photos. Stored photos stay readable for review. */
  photosReleased?: (() => Promise<boolean>) | undefined;
  /** The `business-claim-contest` release decision; only an explicit `true` accepts claims against an owned Business. Pending contests stay reviewable. */
  contestsReleased?: (() => Promise<boolean>) | undefined;
}) {
  function claims(intent?: Parameters<typeof createClassifiedsBusinessClaimStore>[0]["intent"], reason?: WhatsappClaimReviewReason) {
    return createBusinessClaims({
      store: createClassifiedsBusinessClaimStore({ persistence: dependencies.persistence, now: dependencies.now, ...(intent ? { intent } : {}) }),
      ...(dependencies.photos ? { photos: dependencies.photos } : {}),
      ...(dependencies.contestsReleased ? { contestsReleased: dependencies.contestsReleased } : {}),
      now: dependencies.now, newId: dependencies.newId,
      ...(reason ? { opened: event => dependencies.whatsapp?.reviewRequested({ ...event, reason }) } : {}),
      ...(dependencies.claimed ? { claimed: dependencies.claimed } : {}), ...(dependencies.notify ? { notify: dependencies.notify } : {}),
    });
  }
  const actorOf = (actor: ClassifiedsActor) => ({
    id: actor.uid, admin: actor.admin, ...(actor.email ? { email: actor.email } : {}), ...(actor.emailVerified !== undefined ? { emailVerified: actor.emailVerified } : {}),
  });
  /** JSON carries the bytes as base64; the web route decodes them for the administrator's browser. */
  async function readPhoto(input: unknown, actor: ClassifiedsActor) {
    const photo = await claims().readPhoto({ ...photoReference.parse(input), actor: actorOf(actor) });
    if (!photo) return null;
    let binary = "";
    for (const byte of photo.bytes) binary += String.fromCharCode(byte);
    return { mimeType: photo.mimeType, base64: btoa(binary) };
  }
  return {
    /** Anonymous visitors may learn only whether a Business can be contested and whether the WhatsApp path is offered. */
    async readPublic(operation: "claims.contestable" | "claims.whatsapp.offered", input: unknown) {
      if (operation === "claims.whatsapp.offered") return await dependencies.whatsapp?.isOffered() ?? false;
      return claims().readContestable(reference.parse(input));
    },
    read(operation: string, input: unknown, actor: ClassifiedsActor) {
      if (operation === "claims.pending") return claims().listPending({ actor: actorOf(actor) });
      if (operation === "claims.photo") return readPhoto(input, actor);
      if (operation === "claims.whatsapp") return dependencies.whatsapp?.read(input, actor) ?? null;
      return claims().readOwn({ ...reference.parse(input), actor: actorOf(actor) });
    },
    async write(operation: string, input: unknown, actor: ClassifiedsActor) {
      if (operation === "claims.whatsapp.start") return dependencies.whatsapp?.start(input, actor) ?? null;
      if (operation === "claims.submit") {
        const command = submission.parse(input);
        if (command.photos && await dependencies.photosReleased?.().catch(() => false) !== true) throw new BusinessClaimError("unavailable");
        // The receipt keeps a digest of each photo, never its bytes; another photo under the same operation id is a reused key.
        const fingerprint = command.photos ? { ...command, photos: command.photos.map(sha256) } : command;
        return claims({ actorId: actor.uid, key: command.operationId, operation, input: jsonValue(fingerprint) }, await dependencies.whatsapp?.reviewReason(command, actor)).submit({ ...command, actor: actorOf(actor) });
      }
      const command = review.parse(input);
      return claims({ actorId: actor.uid, key: command.operationId, operation, input: jsonValue(command) }).review({ ...command, actor: actorOf(actor) });
    },
  };
}
