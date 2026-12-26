import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { suggestType } from "@/features/business/mural/suggestType";
import { getCategoriesLive } from "@/features/categories/actions/getCategories";

/** The most the model reads of what the person wrote, and the most types it takes in one question. */
const maximumTextLength = 200;
const maximumTypes = 254;

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/**
 * The type of Business that what the person wrote about theirs points to, for the publication of the preview.
 * A POST keeps the text out of addresses and access logs; the account keeps the model from anonymous use.
 */
export async function POST(request: NextRequest) {
  if (!await getCurrentUser()) return answer({ error: "Entre na sua conta." }, 401);
  const body = await request.json().catch(() => null) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim().slice(0, maximumTextLength) : "";
  if (!text) return answer({ error: "Informe o texto." }, 400);
  const types = (await getCategoriesLive()).filter(category => category.isActive).flatMap(category => category.subcategories
    .filter(subcategory => subcategory.isActive)
    .map(subcategory => ({ categoryId: category.id, subcategoryId: subcategory.id, categoryName: category.name, name: subcategory.name })));
  const type = await suggestType(text, types.slice(0, maximumTypes), "/crie-sua-pagina/publicar");
  return answer({ area: type ? `${type.categoryId}:${type.subcategoryId}` : null });
}
