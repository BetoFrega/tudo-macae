// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { CategoryUIProvider, SeedCategoriesButton, type CategoryUIIntegrations } from "../ui";

test("recreates the initial categories only after a confirmation, and says when it fails", async () => {
  const seedCategories = vi.fn().mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce(undefined);
  const user = userEvent.setup();
  render(<CategoryUIProvider integrations={{ seedCategories } as unknown as CategoryUIIntegrations}><SeedCategoriesButton /></CategoryUIProvider>);

  await user.click(screen.getByRole("button", { name: "Recriar categorias iniciais" }));
  await user.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(seedCategories).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Recriar categorias iniciais" }));
  await user.click(screen.getByRole("button", { name: "Recriar categorias" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível recriar todas as categorias.");
  await user.click(screen.getByRole("button", { name: "Recriar categorias" }));
  expect(await screen.findByRole("status")).toHaveTextContent("As categorias iniciais foram recriadas.");
});
