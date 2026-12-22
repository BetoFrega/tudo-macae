import { BasePage } from "./BasePage";

/**
 * Page object model for the front door.
 * @link /src/app/page.tsx
 */
export class HomePage extends BasePage {
  async open() {
    await this.page.goto("/");
  }
}
