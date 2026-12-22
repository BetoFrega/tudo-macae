import type { NextRequest } from "next/server";
import { getCategories } from "@/features/categories/actions/getCategories";
import {
  BusinessCatalogCursorError,
} from "@tudomacae/advertiser-identity/business";
import { catalogFilter, resolveCatalogSelection } from "@/features/business/businessCatalogSelection";
import { listBusinessCatalogPage } from "@/features/business/listBusinessCatalogPage";

function invalidRequest(message: string) {
  return Response.json({ error: message }, { status: 400 });
}

function searchParam(request: NextRequest, name: string) {
  return request.nextUrl.searchParams.get(name)?.trim();
}

function invalidQueryMessage(categoryId?: string, subcategoryId?: string, cursor?: string) {
  if (subcategoryId && !categoryId) return "Uma Subcategoria precisa de sua Categoria.";
  if ([categoryId, subcategoryId, cursor].some(value => (value?.length ?? 0) > 2_048)) return "Parâmetros de catálogo inválidos.";
  return null;
}

async function resolveCatalogFilter(categoryId?: string, subcategoryId?: string) {
  const selection = resolveCatalogSelection(await getCategories(), categoryId, subcategoryId);
  if (categoryId && !selection.category) return { error: "Categoria inválida." };
  if (subcategoryId && !selection.subcategory) return { error: "Subcategoria inválida." };
  return { filter: catalogFilter(selection) };
}

export async function GET(request: NextRequest) {
  const categoryId = searchParam(request, "categoria");
  const subcategoryId = searchParam(request, "subcategoria");
  const cursor = searchParam(request, "cursor");

  const invalidQuery = invalidQueryMessage(categoryId, subcategoryId, cursor);
  if (invalidQuery) return invalidRequest(invalidQuery);
  const resolved = await resolveCatalogFilter(categoryId, subcategoryId);
  if ("error" in resolved) return invalidRequest(resolved.error);

  try {
    const page = await listBusinessCatalogPage({
      ...resolved.filter,
      ...(cursor ? { cursor } : {}),
    });
    return Response.json(page, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  catch (error) {
    if (error instanceof BusinessCatalogCursorError || error instanceof TypeError) {
      return invalidRequest(error.message);
    }
    throw error;
  }
}
