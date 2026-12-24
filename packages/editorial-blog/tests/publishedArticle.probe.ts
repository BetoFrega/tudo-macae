import type * as entry from "../publishedArticle";
export async function run(module: typeof entry) {
  const reader = module.createPublishedSubmissionReader({ now: () => 100, readPublication: async () => ({ article: { status: "published", receiptId: "operation", publishedAt: 100 }, grants: [], media: [], receipt: null }) });
  await reader.read("article");
}
