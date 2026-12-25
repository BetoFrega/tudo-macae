import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
const mocks = vi.hoisted(() => ({ page: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/packages/editorial/publicBlogProduction", () => ({ readPublicBlogPage: mocks.page }));
vi.mock("@/integrations/public-images/editorial", () => ({ editorialLeadImageUrl: vi.fn(() => "/lead.webp") }));
vi.mock("@/integrations/public-images/EditorialImage", () => ({ EditorialImage: ({ alt, loading, sizes }: { alt: string; loading?: string; sizes?: string }) => <span data-alt={alt} data-loading={loading} data-sizes={sizes} /> }));
import BlogPage from "./page";

test("the public page renders each listed post with the lead Media it came with and links the next page", async () => {
  mocks.page.mockResolvedValue({
    items: [
      { id: "with-lead", title: "Com foto", slug: "com-foto", publishedAt: 1, lead: { id: "lead", alt: "Praia", caption: "Orla", credit: "Foto: Ana" } },
      { id: "plain", title: "Sem foto", slug: "sem-foto" },
    ],
    nextCursor: "plain",
  });
  const html = renderToStaticMarkup(await BlogPage({ searchParams: Promise.resolve({ cursor: "first" }) }));
  expect(mocks.page).toHaveBeenCalledWith("first");
  expect(html).toContain("href=\"/noticia/with-lead/com-foto\"");
  expect(html).toContain("data-alt=\"Praia\"");
  expect(html).toContain("Foto: Ana");
  expect(html.match(/data-alt=/g)).toHaveLength(1);
  expect(html).toContain("href=\"/noticias?cursor=plain\"");
});

test("only the first image, on whichever card has one, loads eagerly and every card's image declares its rendered width", async () => {
  const lead = (id: string) => ({ id, title: id, slug: id, lead: { id: "lead", alt: id, caption: "", credit: "" } });
  mocks.page.mockResolvedValue({ items: [{ id: "plain", title: "Sem foto", slug: "sem-foto" }, lead("first"), lead("second")] });
  const html = renderToStaticMarkup(await BlogPage({ searchParams: Promise.resolve({}) }));
  expect(html).toContain("data-alt=\"first\" data-loading=\"eager\" data-sizes=\"(min-width: 1536px) 483px");
  expect(html).toContain("data-alt=\"second\" data-sizes=\"(min-width: 1536px) 483px");
  // The browser takes the first entry that matches, so the dense phone's comes after every breakpoint and before the full width.
  expect(html).toContain("(min-width: 640px) 290px, (min-resolution: 2.5dppx) calc((100vw - 2rem) * 0.69), calc(100vw - 2rem)\"");
});
