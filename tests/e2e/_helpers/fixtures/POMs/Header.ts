import { BasePage } from "./BasePage";

export class Header extends BasePage {
  async clickCreateAd() {
    await this.clickMyAccount();
    await this.click(this.getByRole("dialog", { name: "Minha Conta", exact: true })
      .getByRole("link", { name: "Criar anúncio", exact: true }));
  }

  async clickMyAccount() {
    await this.click(this.getByRole("button", { name: "Minha conta" }));
  }
}
