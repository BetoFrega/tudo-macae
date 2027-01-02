import { z } from "zod";

export const reference = z.object({ id: z.string().min(1) });
export const area = z.object({ categoryId: z.string().min(1), subcategoryId: z.string().min(1), civilDate: z.string().optional() });
export const businessList = z.object({
  namePrefix: z.string().max(100).optional(), categoryId: z.string().min(1).optional(), cursor: z.string().max(4096).optional(), limit: z.number().int().optional(),
  activityArea: z.object({ categoryId: z.string().min(1), subcategoryId: z.string().min(1) }).optional(),
});
export const businessByName = z.object({ name: z.string().max(100) });
export const businessPreview = z.object({ categoryId: z.string(), civilDate: z.string() });
export const ownedIds = z.object({ ids: z.array(z.string().min(1).max(128)).max(100) });
