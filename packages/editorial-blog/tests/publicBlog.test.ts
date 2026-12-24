import { expect, test } from "vitest";
import type { Media } from "@tudomacae/media/model";
import { createPublicBlog, type ListedArticle, type PublicBlogDependencies } from "../publicBlog";

const digest = "a".repeat(64);
function media(id: string, status: Media["status"] = "active"): Media {
  return { id, kind: "article-image", status, revision: 1, digest, storagePath: `media/sha256-${digest}.webp`, mimeType: "image/webp",
    createdAt: 1, updatedAt: 1, alt: `Alt ${id}`, caption: `Legenda ${id}`,
    provenance: { origin: "third-party", displayBasis: "permission", provider: "Prefeitura", permissionReference: "permission", creator: "Ana", credit: "Foto: Ana", acquiredAt: 1 } } as Media;
}
function article(overrides: Partial<ListedArticle> = {}): ListedArticle {
  return { id: "old", title: "Praça", slug: "praca", mediaIds: ["one", "two"], publishedAt: 50, ...overrides };
}
function blog(overrides: Partial<PublicBlogDependencies> = {}) {
  const library = [media("one"), media("two", "staged"), media("three")];
  return createPublicBlog({
    now: () => 100,
    readPublication: async () => ({ article: null, receipt: null, grants: [] }),
    readMedia: async ids => ids.flatMap(id => library.filter(item => item.id === id)),
    listPublished: async () => ({ items: [] }),
    ...overrides,
  });
}

test("an article without its receipt is not public", async () => {
  const reader = blog({ readPublication: async () => ({ article: { status: "published", receiptId: "operation", publishedAt: 50 }, receipt: null, grants: [] }) });
  expect(await reader.article("old")).toEqual({ kind: "unavailable" });
});

test("an identifier outside the article ID shape reads nothing", async () => {
  let reads = 0;
  const reader = blog({ readPublication: async () => {
    reads++;
    return { article: null, receipt: null, grants: [] };
  } });
  expect(await reader.article("../old")).toEqual({ kind: "unavailable" });
  expect(reads).toBe(0);
});

test("a page item carries its first header Media only when it is active and referenced", async () => {
  const listed = [
    article({ id: "lead", leadMediaId: "three", mediaIds: ["three"] }),
    article({ id: "staged", leadMediaId: "two", mediaIds: ["two"] }),
    article({ id: "gallery", legacyHeaderMediaIds: ["one", "three"], mediaIds: ["one", "three"] }),
    article({ id: "foreign", leadMediaId: "one", mediaIds: [] }),
  ];
  const cursors: Array<[number, string | undefined]> = [];
  const reads: string[][] = [];
  const library = [media("one"), media("two", "staged"), media("three")];
  const reader = blog({ readMedia: async (ids) => {
    reads.push(ids);
    return ids.flatMap(id => library.filter(item => item.id === id));
  }, listPublished: async (at, cursor) => {
    cursors.push([at, cursor]);
    return { items: listed, nextCursor: "foreign" };
  } });
  const page = await reader.page("gallery");
  expect(page.nextCursor).toBe("foreign");
  expect(page.items.map(item => [item.id, item.lead?.id])).toEqual([["lead", "three"], ["staged", undefined], ["gallery", "one"], ["foreign", undefined]]);
  // Only the displayed image of a legacy gallery is read.
  expect(reads).toEqual([["three"], ["two"], ["one"], ["one"]]);
  expect(page.items[0]).toMatchObject({ title: "Praça", slug: "praca", publishedAt: 50 });
  await reader.page("../invalid");
  expect(cursors).toEqual([[100, "gallery"], [100, undefined]]);
});

test("a published edition keeps each correction's summary and time, never the editor's account ID", async () => {
  const content = { title: "Praça", body: "Texto.", path: "/noticia/old/praca", sources: [], media: [] };
  const reader = blog({ readPublication: async () => ({
    article: { status: "published", receiptId: "operation", publishedAt: 50 },
    receipt: { operationId: "operation", articleId: "old", status: "completed", content, grants: [], corrections: [{ summary: "Ajuste", createdAt: 60, editorId: "editor" }] }, grants: [],
  }) });
  const article = await reader.article("old");
  expect(article).toMatchObject({ kind: "published", content: { corrections: [{ summary: "Ajuste", createdAt: 60 }] } });
  expect(JSON.stringify(article)).not.toContain("editor\"");
});
