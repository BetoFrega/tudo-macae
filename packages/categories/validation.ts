import { z } from "zod";

// Base schemas
const subcategoryRecordSchema = z.object({
  name: z
    .string()
    .min(1, "Name is required")
    .max(100, "Name must be less than 100 characters"),
  slug: z
    .string()
    .min(1, "Slug is required")
    .max(100, "Slug must be less than 100 characters")
    .regex(
      /^[a-z0-9-]+$/,
      "Slug must contain only lowercase letters, numbers, and hyphens",
    ),
  order: z.number().finite("Order must be finite"),
  businessOrder: z.number().finite("Business order must be finite").optional(),
  isActive: z.boolean(),
});

// Extended schemas for use-cases
export const updateSubcategorySchema = subcategoryRecordSchema.extend({
  categoryId: z.string().min(1, "Category ID is required"),
  subcategoryId: z.string().min(1, "Subcategory ID is required"),
  otherNames: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
});

// Type exports
export type CreateCategoryInput = z.infer<typeof subcategoryRecordSchema> & {
  preferredLayer?: "ads" | "businesses" | undefined;
  icon?: string | undefined;
};
export type UpdateSubcategoryInput = z.infer<typeof updateSubcategorySchema>;
export type CreateSubcategoryInput = Omit<UpdateSubcategoryInput, "subcategoryId">;
export type DeleteCategoryInput = { id: string };
export type DeleteSubcategoryInput = { categoryId: string; subcategoryId: string };
