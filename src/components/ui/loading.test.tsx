// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { PageLoading } from "./loading";

test("the page loading notice reserves the screen and stays at its top", () => {
  render(<PageLoading />);
  const reserved = screen.getByText("Carregando...").parentElement;
  expect(reserved).toHaveClass("min-h-screen", "items-start");
  expect(reserved).not.toHaveClass("items-center");
});
