// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { AuthContext, ResetPasswordForm, type AuthenticationIntegration } from "../ui";
import { authContextFixture, integrationFixture, UI } from "./uiFixture";

function renderForm(integration: Partial<AuthenticationIntegration> = {}) {
  render(
    <UI integration={integrationFixture(integration)}>
      <AuthContext.Provider value={authContextFixture()}><ResetPasswordForm oobCode="disposable-proof" /></AuthContext.Provider>
    </UI>,
  );
}

test("does not skip page instructions on standalone reset", () => {
  renderForm();
  expect(screen.getByLabelText("Nova senha", { exact: true })).not.toHaveFocus();
});
test("an invalid recovery link announces the result and offers a fresh request", async () => {
  renderForm({ resetPassword: async () => ({ success: false, error: "INVALID_OOB_CODE" }) });
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Nova senha", { exact: true }), "abc123");
  await user.click(screen.getByRole("button", { name: "Redefinir senha" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Este link já foi usado ou venceu.");
  expect(screen.getByRole("link", { name: "Solicitar um novo link de recuperação" })).toHaveAttribute("href", "/minha-conta/recuperar-senha");
});

test("a transport failure announces retry and preserves the entered password", async () => {
  renderForm({ resetPassword: async () => {
    throw new Error("private provider diagnostic");
  } });
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Nova senha", { exact: true }), "abc123");
  await user.click(screen.getByRole("button", { name: "Redefinir senha" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível redefinir a senha. Tente novamente.");
  expect(screen.getByLabelText("Nova senha", { exact: true })).toHaveValue("abc123");
  expect(screen.getByRole("button", { name: "Redefinir senha" })).toBeEnabled();
  expect(screen.queryByText("private provider diagnostic")).not.toBeInTheDocument();
});

test("announces the retry deadline without presenting the recovery link as invalid", async () => {
  renderForm({ resetPassword: async () => ({ success: false, retryAfter: 9 }) });
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Nova senha", { exact: true }), "abc123");
  await user.click(screen.getByRole("button", { name: "Redefinir senha" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Muitas tentativas. Aguarde 9 segundos e tente novamente.");
  expect(screen.queryByRole("link", { name: "Solicitar um novo link de recuperação" })).not.toBeInTheDocument();
  expect(screen.getByLabelText("Nova senha", { exact: true })).toHaveValue("abc123");
});
