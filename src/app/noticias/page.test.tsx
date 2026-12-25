import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { publicImageDeviceSizes } from "@tudomacae/public-image-delivery/contract";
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
});

interface Screen {
  /** Viewport width in CSS pixels, after page zoom. */
  viewport: number;
  /** Device pixels per CSS pixel, after page zoom. */
  density: number;
  pointer: "coarse" | "fine";
}

/** The cover width a browser takes on that screen: the first `sizes` entry that matches, then the first wide enough candidate. */
function coverWidth(sizes: string, { viewport, density, pointer }: Screen) {
  const matches = ([, feature, value]: RegExpMatchArray) => ({
    "min-width": viewport >= Number.parseFloat(value!),
    "max-width": viewport <= Number.parseFloat(value!),
    "min-resolution": density >= Number.parseFloat(value!),
    "pointer": pointer === value,
  })[feature!];
  const entry = sizes.split(", ").find(size => Array.from(size.matchAll(/\(([a-z-]+): ([^)]+)\)/gu)).every(matches))!;
  const card = viewport - 32;
  const length = entry.endsWith("calc((100vw - 2rem) * 0.69)") ? card * 0.69 : entry.endsWith("calc(100vw - 2rem)") ? card : Number.parseFloat(entry.split(") ").at(-1)!);
  return publicImageDeviceSizes.find(candidate => candidate >= length * density);
}

test.each<[string, Screen, number]>([
  ["a 390 px phone at density 3", { viewport: 390, density: 3, pointer: "coarse" }, 750],
  ["a 412 px phone at density 2.625", { viewport: 412, density: 2.625, pointer: "coarse" }, 750],
  ["a 430 px phone at density 3", { viewport: 430, density: 3, pointer: "coarse" }, 828],
  ["a phone at density 2", { viewport: 390, density: 2, pointer: "coarse" }, 750],
  ["a density 2 desktop at 150% zoom", { viewport: 500, density: 3, pointer: "fine" }, 1920],
  ["a density 2 desktop at 200% zoom", { viewport: 375, density: 4, pointer: "fine" }, 1920],
  ["a density 2 tablet at 150% zoom", { viewport: 547, density: 3, pointer: "coarse" }, 1920],
])("%s requests a cover as wide as its screen calls for", async (_, size, expected) => {
  mocks.page.mockResolvedValue({ items: [{ id: "first", title: "first", slug: "first", lead: { id: "lead", alt: "first", caption: "", credit: "" } }] });
  const html = renderToStaticMarkup(await BlogPage({ searchParams: Promise.resolve({}) }));
  expect(coverWidth(/data-sizes="([^"]+)"/u.exec(html)![1]!, size)).toBe(expected);
});
