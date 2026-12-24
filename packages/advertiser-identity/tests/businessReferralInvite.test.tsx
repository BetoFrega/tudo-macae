// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { BusinessReferralInvite } from "../discovery";
import { IdentityProvider, type IdentityIntegrations } from "../integration";

const accountSentence = /Você só precisa criar uma conta, com e-mail e senha\./u;

function setup(signedIn: boolean) {
  const navigate = vi.fn();
  const capture = vi.fn();
  const integrations: IdentityIntegrations = {
    Link: props => <a {...props} />, Image: () => null, origin: "https://example.test",
    capture, readBusinesses: async () => ({ items: [] }), readClaimableBusinesses: async () => [], readPublicOfferings: async () => null,
    creationCta: { afterSessionRead: action => action(signedIn), navigate, requestSignIn: continuation => continuation() },
  };
  render(
    <IdentityProvider integrations={integrations}>
      <BusinessReferralInvite referrerTitle="Trilhas do Sana" signedIn={signedIn} searchFieldId="busca" />
      <input id="busca" aria-label="O que você procura?" />
    </IdentityProvider>,
  );
  return { navigate, capture, user: userEvent.setup() };
}

test("names who invited, and its button is told apart from the other registration buttons", async () => {
  const { navigate, capture, user } = setup(false);
  expect(screen.getByRole("region", { name: "Trilhas do Sana convidou você para o Tudo Macaé" })).toHaveTextContent(accountSentence);

  await user.click(screen.getByRole("button", { name: "Cadastrar meu negócio" }));
  expect(capture).toHaveBeenCalledWith("business_creation_cta_clicked", { source_surface: "referral", cta_variant: "create_business", authentication_state: "visitor" });
  expect(navigate).toHaveBeenCalledExactlyOnceWith("/minha-conta/perfis/novo?origem=catalogo&entrada=referral");
});

test("does not ask a signed-in person to create an account", () => {
  setup(true);
  expect(screen.getByRole("region")).toHaveTextContent("É grátis.");
  expect(screen.getByRole("region")).not.toHaveTextContent(accountSentence);
});

test("the search link moves the keyboard to the search field", async () => {
  const { user } = setup(false);
  screen.getByRole("link", { name: "Procure pelo nome" }).focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("textbox", { name: "O que você procura?" })).toHaveFocus();
});
