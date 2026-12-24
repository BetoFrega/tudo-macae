import { describe, expect, test } from "vitest";
import { call, now, ok, setupEditorialMediaRuntime } from "./editorialMediaRuntimeHarness";

setupEditorialMediaRuntime("tests/editorialBlogFixtureWorker.ts");

const digest = (seed: string) => seed.repeat(64).slice(0, 64);
const provenance = { origin: "own-production", creator: "Maria Souza", credit: "Foto: Maria Souza/Tudo Macaé", displayBasis: "own-production", acquiredAt: now };
function media(id: string, seed: string, status = "staged") {
  return { kind: "media", id, body: {
    kind: "article-image", alt: `Foto ${id}`, caption: `Legenda ${id}`, provenance, status, revision: 1,
    storagePath: `media-staged/sha256-${digest(seed)}.webp`, mimeType: "image/webp", digest: digest(seed), createdAt: now, updatedAt: now,
  } };
}
const article = (id: string, body: object) => ({ kind: "article", id, body: { status: "published", title: id, body: "Texto.", slug: id, createdAt: now - 10, updatedAt: now - 10, ...body } });
const readerMedia = (id: string, seed: string) => ({ id, digest: digest(seed), alt: `Foto ${id}`, caption: `Legenda ${id}`, credit: provenance.credit, generated: false });

describe("public article", () => {
  test("serves a Blog post's published edition until it goes offline", async () => {
    await ok("import", [media("lead", "a")]);
    await ok("save", { title: "Praia", body: "Texto de Praia.", leadMediaId: "lead", publish: true });
    expect(await ok("publicArticle", "new-post")).toMatchObject({
      kind: "published", publishedAt: now,
      content: { title: "Praia", path: "/noticia/new-post/praia", media: [readerMedia("lead", "a")], corrections: [] },
    });
    // Not public before its publication instant.
    expect(await ok("publicArticle", "new-post", { now: now - 1 })).toEqual({ kind: "unavailable" });
    // The saved article keeps its text only in `blogContent`, and the page still lists it.
    expect((await ok("publicPage", undefined)).items.map((item: { id: string }) => item.id)).toEqual(["new-post"]);
    await ok("takeOffline", { id: "new-post", expectedRevision: 1 }, { now: now + 1 });
    expect(await ok("publicArticle", "new-post", { now: now + 1 })).toEqual({ kind: "unavailable" });
  });

  test("refuses a receipt whose grant the store does not hold", async () => {
    // The article reads as unavailable, never as its stored fields.
    await ok("import", [media("lead", "a", "active"),
      { kind: "publicationReceipt", id: "receipt", body: { operationId: "receipt", articleId: "drift", status: "completed", content: { title: "x", body: "x", path: "/noticia/drift/x", sources: [], media: [readerMedia("lead", "a")] }, grants: [{ operationId: "receipt", articleId: "drift", mediaId: "lead", revision: 1, digest: digest("a") }] } },
      article("drift", { publishedAt: now - 5, publicationReceiptId: "receipt", mediaIds: ["lead"] })]);
    expect(await ok("publicArticle", "drift")).toEqual({ kind: "unavailable" });
  });

  test.each([undefined, 7, ""])("does not serve a published article whose receipt pointer is %j", async (pointer) => {
    await ok("import", [article("pointer", { publishedAt: now - 5, ...(pointer === undefined ? {} : { publicationReceiptId: pointer }) })]);
    expect(await ok("publicArticle", "pointer")).toEqual({ kind: "unavailable" });
  });

  test("a receipt whose stored content is not reader content is a data error, never a page", async () => {
    await ok("import", [
      { kind: "publicationReceipt", id: "receipt", body: { operationId: "receipt", articleId: "corrupt", status: "completed", content: {}, grants: [] } },
      article("corrupt", { publishedAt: now - 5, publicationReceiptId: "receipt" }),
    ]);
    expect((await call("publicArticle", "corrupt")).error).toBeDefined();
  });
});

describe("public page", () => {
  test("lists visible published articles, newest publication first, twenty per page, with the lead Media", async () => {
    const published = Array.from({ length: 21 }, (_, index) => article(`post-${String(index).padStart(2, "0")}`, { publishedAt: now - 100 + index, mediaIds: [] }));
    await ok("import", [
      ...published, media("lead", "a", "active"),
      article("featured", { publishedAt: now - 1, leadMediaId: "lead", mediaIds: ["lead"], publicationReceiptId: "blog-featured" }),
      article("draft", { status: "draft", publishedAt: now - 2 }),
      article("scheduled", { publishedAt: now + 1 }),
    ]);
    const first = await ok("publicPage", undefined);
    expect(first.items).toHaveLength(20);
    expect(first.items[0]).toEqual({ id: "featured", title: "featured", slug: "featured", publishedAt: now - 1, lead: readerMedia("lead", "a") });
    expect(first.items.slice(1).map((item: { id: string }) => item.id)).toEqual(published.slice(2).reverse().map(item => item.id));
    expect(first.nextCursor).toBe("post-02");
    const second = await ok("publicPage", first.nextCursor);
    expect(second).toEqual({ items: [
      { id: "post-01", title: "post-01", slug: "post-01", publishedAt: now - 99 },
      { id: "post-00", title: "post-00", slug: "post-00", publishedAt: now - 100 },
    ] });
    // A cursor naming no listed article restarts at the first page.
    expect((await ok("publicPage", "scheduled")).items[0].id).toBe("featured");
  });

  test("lists an article whatever the shape of its stored corrections, which the page never shows", async () => {
    await ok("import", [
      article("receipt-shape", { publishedAt: now - 1, corrections: [{ summary: "Ajuste", createdAt: now - 1, editorId: "editor" }] }),
      article("redacao-shape", { publishedAt: now - 2, corrections: [{ summary: "Ajuste", correctedAt: now - 1 }] }),
    ]);
    expect((await ok("publicPage", undefined)).items.map((item: { id: string }) => item.id)).toEqual(["receipt-shape", "redacao-shape"]);
  });
});

// Each D1 batch is a round trip to the primary; one per listed article took 21 of them, 3 s, in production.
describe("round trips", () => {
  test("an article reads its receipt, grants and current Media in one, ignoring what another operation was granted", async () => {
    const ids = ["lead", "body"];
    const grant = (operationId: string, mediaId: string, seed: string) => ({ operationId, articleId: "post", mediaId, revision: 1, digest: digest(seed) });
    const grants = [grant("receipt", "lead", "a"), grant("receipt", "body", "b")];
    await ok("import", [
      media("lead", "a", "active"), media("body", "b", "active"), { kind: "media", id: "stray", body: { kind: "unknown", status: "active", createdAt: now } },
      ...[...grants, grant("other", "stray", "c")].map(body => ({ kind: "publicationGrant", id: `${body.operationId.length}-${body.operationId}${body.mediaId}`, body })),
      { kind: "publicationReceipt", id: "receipt", body: { operationId: "receipt", articleId: "post", status: "completed", grants,
        content: { title: "x", body: "x", path: "/noticia/post/x", sources: [], media: [readerMedia("lead", "a"), readerMedia("body", "b")] } } },
      article("post", { publishedAt: now - 5, publicationReceiptId: "receipt", mediaIds: ids }),
    ]);

    const read = await call("publicArticle", "post");

    expect(read.value).toMatchObject({ kind: "published", content: { media: [readerMedia("lead", "a"), readerMedia("body", "b")] } });
    expect(read.roundTrips).toBe(1);
  });

  test("a Blog page reads its articles and their lead Media in two, whatever the number of articles", async () => {
    const ids = Array.from({ length: 12 }, (_, index) => `post-${String(index).padStart(2, "0")}`);
    await ok("import", ids.flatMap((id, index) => [
      media(`media-${id}`, index.toString(16), "active"), article(id, { publishedAt: now - 5 - index, leadMediaId: `media-${id}`, mediaIds: [`media-${id}`] }),
    ]));

    const page = await call("publicPage");

    expect(page.value.items.map((item: { lead?: { id: string } }) => item.lead?.id)).toEqual(ids.map(id => `media-${id}`));
    expect(page.roundTrips).toBe(2);
  });
});
