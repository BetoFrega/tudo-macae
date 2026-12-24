import type * as entry from "../publicBlog";
export async function run(module: typeof entry) {
  const blog = module.createPublicBlog({
    now: () => 100,
    readPublication: async () => ({ article: null, receipt: null, grants: [], media: [] }),
    readMedia: async () => [],
    listPublished: async () => ({ items: [] }),
  });
  await blog.article("article");
  await blog.page();
}
