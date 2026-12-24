import { pageObject } from "../../fixtures/POMs/pageObject";
import { waitForHydration } from "../../click";
import type { Locator, Page } from "@playwright/test";
import { BasePage } from "../../fixtures/POMs/BasePage";

export class AdminMediaPage extends BasePage {
  route: string;

  constructor(page: Page, route = "/admin/midias") {
    super(page);
    this.route = route;
  }

  /** Navigates without waiting for the library — for asserting the guard. */
  async goto() {
    await this.page.goto(this.route);
  }

  /**
   * Navigates and waits for the library to be there to work with. Partial
   * Prerendering paints the static shell and then streams the rendered page
   * over it, so both copies are in the DOM for a moment and every locator here
   * is ambiguous until that window closes.
   */
  async open() {
    await this.goto();
    await this.waitForReady(
      this.kindSelect,
      this.fileField,
      this.altField,
      this.captionField,
      this.originSelect,
      this.creatorField,
      this.creditField,
      this.acquiredAtField,
      this.submitButton,
    );
  }

  get heading() {
    return this.getByRole("heading", { name: "Acervo de mídia" });
  }

  /** The registration form, scoped so its labels never collide with the edit dialog's. */
  private get form() {
    return this.getByTestId("media-form");
  }

  get kindSelect() {
    return this.form.getByLabel("Espécie");
  }

  get fileField() {
    return this.form.getByLabel("Arquivo");
  }

  get altField() {
    return this.form.getByLabel("Texto alternativo");
  }

  get captionField() {
    return this.form.getByLabel("Legenda");
  }

  get originSelect() {
    return this.form.getByLabel("Origem");
  }

  get creatorField() {
    return this.form.getByLabel("Autoria");
  }

  get creditField() {
    return this.form.getByLabel("Crédito");
  }

  get acquiredAtField() {
    return this.form.getByLabel("Data de aquisição");
  }

  get submitButton() {
    return this.form.getByRole("button", { name: "Cadastrar mídia" });
  }

  async chooseFile(name: string, mimeType: string, buffer: Buffer) {
    await (await waitForHydration(this.fileField)).setInputFiles({ name, mimeType, buffer });
  }

  async submit() {
    await this.click(this.submitButton);
    // Upload preparation, transfer and finalization finish before effects are read.
    await this.form.getByRole("button", { name: "Cadastrando...", exact: true })
      .waitFor({ state: "hidden" });
  }

  /** A card in the library, located by its accessible image. */
  card(alt: string): Locator {
    return this.getByTestId("media-card").filter({ has: pageObject(this.page).getByRole("img", { name: alt, exact: true }) });
  }

  private get editForm() {
    return this.getByTestId("media-edit-form");
  }

  async openEditDialog(alt: string) {
    await this.click(this.card(alt).getByRole("button", { name: `Editar mídia: ${alt}`, exact: true }));
  }

  get editAltField() {
    return this.editForm.getByLabel("Texto alternativo");
  }

  get editCreditField() {
    return this.editForm.getByLabel("Crédito");
  }

  get editFileField() {
    return this.editForm.getByLabel("Arquivo");
  }

  get saveEditButton() {
    return this.editForm.getByRole("button", { name: "Salvar alterações" });
  }

  get editReasonField() {
    return this.getByLabel("Motivo da correção");
  }

  async saveEdit(reason?: string) {
    if (reason !== undefined) await (await waitForHydration(this.editReasonField)).fill(reason);
    await this.click(this.saveEditButton);
  }
}
