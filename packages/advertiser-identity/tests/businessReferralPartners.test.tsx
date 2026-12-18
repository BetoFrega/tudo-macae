// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { BusinessReferralPartners } from "../presentation";

const Link = (props: { href: string }) => <a {...props} />;

test("links the referrer and each referred Business to its public page", () => {
  render(<BusinessReferralPartners Link={Link} partners={{ referrer: { id: "t1", title: "Trilhas do Sana" }, referred: [{ id: "b2", title: "Bolos da Bia" }] }} />);
  const section = screen.getByRole("region", { name: "Parceiros" });
  expect(within(section).getByText("Indicado por")).toContainElement(within(section).getByRole("link", { name: "Trilhas do Sana" }));
  expect(within(section).getByRole("link", { name: "Trilhas do Sana" })).toHaveAttribute("href", "/negocio/t1/trilhas-do-sana");
  expect(within(within(section).getByRole("list", { name: "Indicou" })).getByRole("link", { name: "Bolos da Bia" })).toHaveAttribute("href", "/negocio/b2/bolos-da-bia");
});

test("renders nothing for a Business without partners", () => {
  const { container } = render(<BusinessReferralPartners Link={Link} partners={{ referred: [] }} />);
  expect(container).toBeEmptyDOMElement();
});
