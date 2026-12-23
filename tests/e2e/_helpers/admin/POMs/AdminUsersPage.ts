import { BasePage } from "../../fixtures/POMs/BasePage";

/**
 * Page object model for the Admin Users Page.
 * @link /src/app/admin/usuarios/page.tsx
 */
export class AdminUsersPage extends BasePage {
  get heading() {
    return this.getByRole("heading", { name: "Usuários" });
  }

  get emailColumnHeader() {
    return this.getByRole("columnheader", { name: "Email" });
  }

  get nameColumnHeader() {
    return this.getByRole("columnheader", { name: "Nome" });
  }

  get createdAtColumnHeader() {
    return this.getByRole("columnheader", { name: "Data de Criação" });
  }

  get lastAccessColumnHeader() {
    return this.getByRole("columnheader", { name: "Último Acesso" });
  }

  get adminColumnHeader() {
    return this.getByRole("columnheader", { name: "Admin" });
  }

  get sortByEmailLink() {
    return this.emailColumnHeader.getByRole("link", { name: "Email", exact: true });
  }

  /** Narrows the list, which shows only its first rows until asked for more. */
  async search(text: string) {
    await this.getByRole("searchbox", { name: "Buscar por nome ou e-mail" }).fill(text);
  }

  getUserRow(email: string) {
    return this.getByRole("row").filter({ hasText: email });
  }

  getGrantAdminButton(email: string) {
    return this.getUserRow(email).getByRole("button", {
      name: /Tornar.*admin/i,
    });
  }

  getRemoveAdminButton(email: string) {
    return this.getUserRow(email).getByRole("button", {
      name: /Remover admin/i,
    });
  }

  get dialog() {
    return this.getByRole("dialog");
  }

  get addAdminDialogTitle() {
    return this.getByText("Adicionar Admin");
  }

  get removeAdminDialogTitle() {
    return this.getByText("Remover Admin");
  }

  get confirmButton() {
    return this.getByRole("button", { name: "Confirmar" });
  }
}
