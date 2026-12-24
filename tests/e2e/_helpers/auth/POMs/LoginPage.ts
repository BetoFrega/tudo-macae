import { BasePage } from "../../fixtures/POMs/BasePage";
import { waitForHydration } from "../../click";

export class LoginPage extends BasePage {
  private async fillEmail(email: string) {
    await (await waitForHydration(this.getByRole("textbox", { name: "E-mail" }))).fill(email);
  }

  private async fillPassword(password: string) {
    await (await waitForHydration(this.getByRole("textbox", { name: "Senha" }))).fill(password);
  }

  private async submit() {
    await this.click(this.getByRole("button", { name: "Entrar" }));
  }

  private async openLoginDialog() {
    await this.click(this.getByRole("button", { name: "Entrar" }));
  }

  async login(email: string, password: string) {
    await this.openLoginDialog();
    await this.fillEmail(email);
    await this.fillPassword(password);
    await this.submit();
  }
}
