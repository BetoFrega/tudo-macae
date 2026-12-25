import { expect, test } from "../_helpers/fixtures";
import { expectEnlargedTextFits } from "../_helpers/expectEnlargedTextFits";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";

test.describe("Category Navigation", () => {
  test("navigates through the shared header and direct SEO routes", async ({
    page,
    categoryFixture,
    storeCategoriesPage,
  }) => {
    const { category, subcategory } = categoryFixture;

    await test.step("Navigate to Category via Header (Desktop)", async () => {
      await page.goto("/");
      await storeCategoriesPage.clickHeaderCategory(category.name);
      await expect(storeCategoriesPage.getHeading(category.name)).toBeVisible();
    });

    await test.step("The menu link to all categories keeps the page title below the header", async () => {
      await page.goto("/negocios");
      await storeCategoriesPage.clickAllClassifieds();
      await expect(page).toHaveURL(/\/#classificados$/);
      const title = storeCategoriesPage.getHeading("Encontre em Macaé");
      await expect(title).toBeVisible();
      await expect.poll(async () => {
        const [heading, header] = await Promise.all([title.boundingBox(), pageObject(page).getByRole("banner").boundingBox()]);
        return heading && header ? heading.y - (header.y + header.height) : -1;
      }).toBeGreaterThanOrEqual(0);
    });

    await test.step("Navigate to Category via Homepage", async () => {
      await page.goto("/");
      // Scroll to nav if needed (playwright handles auto-scroll usually)
      await storeCategoriesPage.clickHomepageCategory(category.name);

      await expect(storeCategoriesPage.getHeading(category.name)).toBeVisible();
    });

    await test.step("Direct access to SEO URL", async () => {
      await storeCategoriesPage.gotoCategory(category.id, category.slug);
      await expect(storeCategoriesPage.getHeading(category.name)).toBeVisible();
      await expect(
        storeCategoriesPage.getEmptyStateHeading(category.name),
      ).toBeVisible();
      await expect(storeCategoriesPage.getPublishAdLink()).toHaveAttribute(
        "href",
        "/publicar",
      );
    });

    await test.step("The way back from an invalid page of ads fits phones with enlarged text", async () => {
      await page.goto(`/categoria/${category.id}/${category.slug}?adCursor=invalido`);
      await expect(pageObject(page).getByRole("link", { name: "Primeira página de anúncios" })).toBeVisible();
      await expectEnlargedTextFits(page, [320, 390]);
    });

    await test.step("Direct access to Subcategory SEO URL", async () => {
      await storeCategoriesPage.gotoSubcategory(
        category.id,
        category.slug,
        subcategory.id,
        subcategory.slug,
      );
      await expect(
        storeCategoriesPage.getHeading(subcategory.name),
      ).toBeVisible();
    });
  });
});
