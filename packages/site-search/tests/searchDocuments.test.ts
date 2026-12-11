import { describe, expect, test } from "vitest";
import {
  adSearchDocument,
  businessSearchDocument,
  staticPageSearchDocuments,
  taxonomySearchDocuments,
  type SearchTaxonomy,
  type SiteSearchDocument,
} from "../documents";
import { origin, searchWith } from "./siteSearchFixture";

const taxonomy: SearchTaxonomy = {
  categories: [
    {
      id: "c1", name: "Restaurantes", slug: "restaurantes", isActive: true,
      subcategories: [
        { id: "s1", name: "Padarias", slug: "padarias", isActive: true },
        { id: "s2", name: "Rodízios", slug: "rodizios", isActive: false },
      ],
    },
    {
      id: "c2", name: "Arquivada", slug: "arquivada", isActive: false,
      subcategories: [{ id: "s3", name: "Antiga", slug: "antiga", isActive: true }],
    },
  ],
};

/** What a visitor sees when the index answers with these documents, in this order. */
async function presented(documents: SiteSearchDocument[]) {
  const { search } = searchWith({
    status: "ok",
    chunks: documents.map(document => ({ key: `${origin}${document.path}`, title: document.title, text: document.text })),
  });
  const response = await search.search("macaé");
  return response.outcome === "results" ? response.results.map(({ type, path, title }) => ({ type, path, title })) : response;
}

describe("site search documents", () => {
  test("every projected page is presented with its type, canonical path and title", async () => {
    const documents = [
      businessSearchDocument({
        id: "b1", title: "Padaria Ção & Cia",
        activityAreas: [{ categoryId: "c1", subcategoryId: "s1" }],
      }, taxonomy),
      adSearchDocument({
        id: "a1", title: "Bolo de pote", slug: "bolo-de-pote", text: "Encomendas.",
        categoryId: "c1", subcategoryId: "s1",
      }, taxonomy),
      ...taxonomySearchDocuments(taxonomy),
      ...staticPageSearchDocuments(),
    ];

    await expect(presented(documents)).resolves.toEqual([
      { type: "business", path: "/negocio/b1/padaria-cao-cia", title: "Padaria Ção & Cia" },
      { type: "ad", path: "/anuncio/a1/bolo-de-pote", title: "Bolo de pote" },
      { type: "category", path: "/categoria/c1/restaurantes", title: "Restaurantes" },
      { type: "subcategory", path: "/categoria/c1/restaurantes/s1/padarias", title: "Restaurantes › Padarias" },
      { type: "page", path: "/", title: "Tudo Macaé" },
      { type: "page", path: "/negocios", title: "Negócios em Macaé" },
      { type: "page", path: "/termos-e-condicoes", title: "Termos e condições" },
      { type: "page", path: "/politica-de-privacidade", title: "Política de privacidade" },
    ]);
  });

  test("leaves out inactive Categories and Subcategories", () => {
    expect(taxonomySearchDocuments(taxonomy).map(document => document.id)).toEqual([
      "category:c1",
      "subcategory:c1/s1",
    ]);
  });

  test("a Business is found by its activity area as well as its own words", () => {
    const document = businessSearchDocument({
      id: "b1", title: "Da Mata", description: "  Pães   e bolos. ",
      activityAreas: [{ categoryId: "c1", subcategoryId: "s1" }, { categoryId: "c9", subcategoryId: "s9" }],
    }, taxonomy);

    expect(document).toMatchObject({ id: "business:b1", description: "Pães   e bolos." });
    expect(document.text).toBe("Da Mata\nPães e bolos.\nRestaurantes › Padarias");
  });

  test("what a Business sells and what an Ad's photos show are searchable text", () => {
    const business = businessSearchDocument({
      id: "b1", title: "Forneria", activityAreas: [],
      offerings: [{ name: "Pizza margherita", description: "Forno a lenha." }, { name: "Calzone", description: "" }],
    }, taxonomy);
    const ad = adSearchDocument({
      id: "a1", title: "Bicicleta", slug: "bicicleta", text: "Aro 29.", categoryId: "c1", subcategoryId: "s1",
      images: [{ title: "Quadro", description: "Alumínio sem riscos." }, {}],
    }, taxonomy);

    expect(business.text).toBe("Forneria\nPizza margherita: Forno a lenha.\nCalzone");
    expect(ad.text).toBe("Bicicleta\nAro 29.\nRestaurantes › Padarias\nQuadro: Alumínio sem riscos.");
  });
});
