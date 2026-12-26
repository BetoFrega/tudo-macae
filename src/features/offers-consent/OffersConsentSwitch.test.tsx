// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { OffersConsentSwitch } from "./OffersConsentSwitch";

const mocks = vi.hoisted(() => ({ changeOffersConsent: vi.fn() }));
vi.mock("./actions", () => ({ changeOffersConsent: mocks.changeOffersConsent }));

test("while saving, the switch keeps the keyboard focus and ignores repeated presses", async () => {
  let answer: (value: { status: "saved"; granted: boolean }) => void = () => {};
  mocks.changeOffersConsent.mockReturnValue(new Promise((resolve) => {
    answer = resolve;
  }));
  const user = userEvent.setup();
  render(<OffersConsentSwitch granted={false} />);
  const control = screen.getByRole("switch", { name: "Receber ofertas e promoções por e-mail" });
  await user.click(control);
  await user.keyboard(" ");
  expect(control).toHaveFocus();
  expect(control).toHaveAttribute("aria-disabled", "true");
  expect(mocks.changeOffersConsent.mock.calls).toEqual([[true, "preferences"]]);
  answer({ status: "saved", granted: true });
  expect(await screen.findByText("Pronto: você vai receber ofertas e promoções por e-mail.")).toBeVisible();
  expect(control).toHaveAttribute("aria-checked", "true");
});

test("a save whose answer was lost says so and lets the person try again", async () => {
  mocks.changeOffersConsent.mockReset().mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce({ status: "saved", granted: true });
  const user = userEvent.setup();
  render(<OffersConsentSwitch granted={false} />);
  const control = screen.getByRole("switch", { name: "Receber ofertas e promoções por e-mail" });
  await user.click(control);
  expect(await screen.findByText("Não deu para salvar agora. Tente de novo.")).toBeVisible();
  await user.click(control);
  expect(await screen.findByText("Pronto: você vai receber ofertas e promoções por e-mail.")).toBeVisible();
});

test("with the points store off, the switch revokes a consent but cannot grant it again", async () => {
  mocks.changeOffersConsent.mockReset().mockResolvedValue({ status: "saved", granted: false });
  const user = userEvent.setup();
  render(<OffersConsentSwitch granted canGrant={false} />);
  const control = screen.getByRole("switch", { name: "Receber ofertas e promoções por e-mail" });
  await user.click(control);
  expect(await screen.findByText("Pronto: você não vai mais receber ofertas e promoções.")).toBeVisible();
  expect(control).toHaveAttribute("aria-disabled", "true");
  await user.click(control);
  expect(mocks.changeOffersConsent.mock.calls).toEqual([[false, "preferences"]]);
});
