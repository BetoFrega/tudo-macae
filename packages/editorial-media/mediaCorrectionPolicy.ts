import { z } from "zod";
import { articleImageMetadataInputSchema } from "@tudomacae/media/model";

export const correctMediaMetadataSchema = z.strictObject({
  mediaId: z.string().trim().min(1).max(200).regex(/^[^/]+$/u),
  expectedRevision: z.number().int().positive(),
  metadata: articleImageMetadataInputSchema,
  reason: z.string().trim().min(1).max(1_000),
  idempotencyKey: z.string().trim().min(1).max(200).regex(/^[^/]+$/u).optional(),
});
export type CorrectMediaMetadataInput = z.infer<typeof correctMediaMetadataSchema>;
