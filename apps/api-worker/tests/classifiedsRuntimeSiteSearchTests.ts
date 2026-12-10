import { expect, test, vi } from "vitest";
import { createClassifiedsPersistence } from "../classifieds";
import { readSiteSearchProjection, runSiteSearchIndexSync, type SiteSearchIndexWriter } from "../lib/siteSearchIndexSync";
import { ad, call, category, classifiedsDatabase, profile } from "./classifiedsRuntimeHarness";

const subcategory = (id: string, categoryId: string, isActive = true) => ({ kind: "subcategory", id, namespace: categoryId, body: { name: id, slug: id, order: 1, isActive, categoryId } });

async function seed(...records: object[]) {
  const result = await call({ action: "importRecords", records });
  expect(result.error, result.message).toBeUndefined();
}

async function seedCatalog() {
  const bakery = profile("bakery");
  const listed = ad("listed", "bakery");
  await seed(
    { ...category("food"), body: { ...category("food").body, name: "Alimentação" } },
    { ...subcategory("bakeries", "food"), body: { ...subcategory("bakeries", "food").body, name: "Padarias" } },
    subcategory("retired", "food", false),
    { ...bakery, body: { ...bakery.body, title: "Padaria do Clóvis", activityAreas: [{ categoryId: "food", subcategoryId: "bakeries" }] } },
    { ...profile("no-contact"), body: { ...profile("no-contact").body, contacts: [] } },
    { ...listed, body: { ...listed.body, title: "Bolo de pote", slug: "bolo-de-pote", text: "Bolos caseiros.", categoryId: "food", subcategoryId: "bakeries", images: [] } },
    { ...ad("paused", "bakery"), body: { ...ad("paused", "bakery").body, status: "paused", slug: "paused", text: "", categoryId: "food", subcategoryId: "bakeries", images: [] } },
  );
}

test("the site search projection holds every public page and nothing that is hidden", async () => {
  await seedCatalog();
  const documents = await readSiteSearchProjection(createClassifiedsPersistence({ database: await classifiedsDatabase() }), "projection");
  expect(documents.map(document => document.path)).toEqual([
    "/", "/negocios", "/termos-e-condicoes", "/politica-de-privacidade",
    "/categoria/food/food", "/categoria/food/food/bakeries/bakeries",
    "/negocio/bakery/padaria-do-clovis",
    "/anuncio/listed/bolo-de-pote",
  ]);
  expect(documents.find(document => document.type === "business")?.text).toBe("Padaria do Clóvis\nDescrição\nAlimentação › Padarias");
});

test("the hourly run sends the projection to the bound index and logs counts, never page text", async () => {
  await seedCatalog();
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  const sync = vi.fn<SiteSearchIndexWriter["sync"]>(async documents => ({ upserted: documents.length, removed: 0, unchanged: 0 }));
  const database = await classifiedsDatabase();
  const env = { WORKERS_ENVIRONMENT: "test" } as unknown as Env;
  await runSiteSearchIndexSync({ classifiedsPersistence: () => createClassifiedsPersistence({ database }), siteSearchIndex: () => ({ sync }) }, env);
  const [documents, correlationId] = sync.mock.calls[0]!;
  expect(documents).toHaveLength(8);
  const event = JSON.parse(String(info.mock.calls.at(-1)![0]));
  expect(event).toMatchObject({ event: "site_search_index_sync", outcome: "synchronized", documents: 8, upserted: 8, removed: 0, correlationId });
  expect(JSON.stringify(event)).not.toContain("Clóvis");
  info.mockRestore();

  // Deployments without the binding skip the run instead of failing maintenance.
  sync.mockClear();
  await runSiteSearchIndexSync({ classifiedsPersistence: () => createClassifiedsPersistence({ database }) }, env);
  expect(sync).not.toHaveBeenCalled();
});

test("a failed index write fails the run and names only the error", async () => {
  await seedCatalog();
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const database = await classifiedsDatabase();
  const run = runSiteSearchIndexSync({ classifiedsPersistence: () => createClassifiedsPersistence({ database }), siteSearchIndex: () => ({ sync: async () => Promise.reject(new RangeError("empty")) }) }, { WORKERS_ENVIRONMENT: "test" } as unknown as Env);
  await expect(run).rejects.toBeInstanceOf(RangeError);
  expect(JSON.parse(String(error.mock.calls[0]![0]))).toMatchObject({ event: "site_search_index_sync", outcome: "failed", errorName: "RangeError" });
  error.mockRestore();
});

test("the projection reads every discoverable Ad past one discovery page", async () => {
  await seedCatalog();
  // One more than a discovery page, so the read must follow the page position.
  const many = Array.from({ length: 31 }, (_, index) => {
    const record = ad(`many-${String(index).padStart(2, "0")}`, "bakery");
    return { ...record, body: { ...record.body, createdAt: record.body.createdAt - index - 1, slug: record.id, text: "", categoryId: "food", subcategoryId: "bakeries", images: [] } };
  });
  await seed(...many);
  const documents = await readSiteSearchProjection(createClassifiedsPersistence({ database: await classifiedsDatabase() }), "pages");
  expect(documents.filter(document => document.type === "ad")).toHaveLength(32);
});
