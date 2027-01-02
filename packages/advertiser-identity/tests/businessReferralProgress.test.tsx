// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { BusinessReferralLanding, BusinessReferralProgress } from "../discovery";
import { IdentityProvider, type IdentityIntegrations } from "../integration";

function integrations(capture: IdentityIntegrations["capture"]): IdentityIntegrations {
  return {
    Link: props => <a {...props} />, Image: () => null, origin: "https://www.tudomacae.com.br",
    capture, readBusinesses: async () => ({ items: [] }), readClaimableBusinesses: async () => [], readPublicOfferings: async () => null,
  };
}

test("shows the owner's next step, points and a WhatsApp invite carrying the referral link", async () => {
  const capture = vi.fn();
  render(
    <IdentityProvider integrations={integrations(capture)}>
      <BusinessReferralProgress
        business={{ id: "bolos-01", title: "Bolos da Ana" }}
        progress={{ businessId: "bolos-01", hasWhatsapp: true, hasPublishedAd: false, validReferrals: 1, points: 20, balance: 20 }}
        source="completion"
      />
    </IdentityProvider>,
  );
  const section = screen.getByRole("region", { name: "Próximos passos de Bolos da Ana" });
  expect(within(section).getByRole("progressbar", { name: "Passos concluídos" })).toHaveAttribute("aria-valuetext", "3 de 5");
  expect(within(section).getAllByRole("listitem").map(item => item.textContent)).toEqual([
    "Criou a página (concluído)",
    "Pôs o WhatsApp (concluído)",
    "Publicou o primeiro produto (pendente)Publicar anúncio",
    "1ª indicação (concluído)",
    "2ª indicação (pendente)",
  ]);
  expect(within(section).getByRole("link", { name: "Publicar anúncio" })).toHaveAttribute("href", "/publicar");
  expect(within(section).getByText("20 pontos")).toBeVisible();

  const invite = within(section).getByRole("link", { name: "Convidar pelo WhatsApp" });
  const message = new URL(invite.getAttribute("href")!).searchParams.get("text");
  expect(message).toBe("Oi! Cadastrei Bolos da Ana no Tudo Macaé, o catálogo de negócios de Macaé. É grátis: cadastre o seu também.\nhttps://www.tudomacae.com.br/negocios?indicacao=bolos-01&utm_source=whatsapp&utm_medium=indicacao&utm_campaign=convite-negocio");
  invite.addEventListener("click", event => event.preventDefault());
  await userEvent.click(invite);
  expect(capture).toHaveBeenCalledExactlyOnceWith("business_referral_invite_shared", { source_surface: "completion", business_id: "bolos-01", share_method: "whatsapp" });
});

test("records a landing only when the address carries a referral", () => {
  const capture = vi.fn();
  window.history.replaceState(null, "", "/negocios?indicacao=bolos-01");
  const { unmount } = render(<IdentityProvider integrations={integrations(capture)}><BusinessReferralLanding /></IdentityProvider>);
  unmount();
  window.history.replaceState(null, "", "/negocios");
  render(<IdentityProvider integrations={integrations(capture)}><BusinessReferralLanding /></IdentityProvider>);
  expect(capture).toHaveBeenCalledExactlyOnceWith("business_referral_landed", { referrer_id: "bolos-01" });
});

test.each([
  [0, 0, "Publicou o primeiro produto (pendente)Montar catálogo"],
  [1, 0, "Publicou o primeiro produto (pendente)Ver catálogo"],
  [2, 2, "Publicou o primeiro produto (concluído)Publicar anúncio"],
])("with %i catalog items, %i visible, the first product step leads to or counts the catalog (TDM-091 v1)", (items, published, step) => {
  render(
    <IdentityProvider integrations={integrations(vi.fn())}>
      <BusinessReferralProgress
        business={{ id: `doces-${items}`, title: `Doces ${items}` }}
        progress={{ businessId: "doces", hasWhatsapp: true, hasPublishedAd: false, validReferrals: 0, points: 0, balance: 0 }}
        source="account"
        catalog={{ href: "/minha-conta/negocios/doces/catalogo", items, published }}
      />
    </IdentityProvider>,
  );
  const section = screen.getByRole("region", { name: `Próximos passos de Doces ${items}` });
  expect(within(section).getAllByRole("listitem")[2]).toHaveTextContent(step, { normalizeWhitespace: false });
});
