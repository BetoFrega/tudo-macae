// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { YourPlace, YourPlaceDraft } from "./YourPlace";

vi.mock("../BusinessCreationCta", () => ({ CreationIntegration: ({ children }: { children: ReactNode }) => children }));
vi.mock("@tudomacae/advertiser-identity/discovery", () => ({ businessNameMaxLength: 100, useBusinessCreation: () => vi.fn() }));
afterEach(cleanup);

const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Nome do negócio, ou o seu" });
const mural = (empty: boolean) => (
  <YourPlaceDraft>{empty ? <div key="empty"><YourPlace /></div> : <ul key="plates"><li><YourPlace /></li></ul>}</YourPlaceDraft>
);

test("a result that moves the form keeps the typed name, and the focus only while the person is in it", () => {
  const { rerender } = render(mural(false));
  const first = field();
  first.focus();
  fireEvent.change(first, { target: { value: "Ana Bolos" } });
  rerender(mural(true));
  expect(field()).not.toBe(first);
  expect(field()).toHaveValue("Ana Bolos");
  expect(field()).toHaveFocus();

  field().blur();
  rerender(mural(false));
  expect(field()).toHaveValue("Ana Bolos");
  expect(field()).not.toHaveFocus();
});
