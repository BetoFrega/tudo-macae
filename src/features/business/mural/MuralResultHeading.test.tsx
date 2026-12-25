// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { MuralResultHeading, NearbyTypeLink } from "./MuralResultHeading";

const capture = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture } }));
vi.mock("next/link", () => ({
  default: ({ prefetch: _prefetch, onClick, onNavigate, ...props }: React.ComponentProps<"a"> & { prefetch?: boolean; onNavigate?: (event: { preventDefault: () => void }) => void }) => (
    <a
      {...props}
      onClick={(event) => {
        event.preventDefault();
        onClick?.(event);
        if (!event.ctrlKey) onNavigate?.({ preventDefault: () => {} });
      }}
    />
  ),
}));
afterEach(cleanup);

const heading = (resultKey: string, text: string) => <MuralResultHeading id="result" resultKey={resultKey} search={new URLSearchParams(resultKey.slice(1)).get("busca") ?? undefined} heading={text} announcement={text} />;

test("announces a new result once and stays silent on arrival and when more plates appear", () => {
  const { rerender } = render(heading("/", "3 negócios de Macaé"));
  const status = screen.getByRole("status");
  expect(status).toBeEmptyDOMElement();
  rerender(heading("/?busca=bolo", "2 negócios para “bolo”"));
  expect(status).toHaveTextContent("2 negócios para “bolo”");
  const announced = status.firstChild;
  rerender(heading("/?busca=bolo", "2 negócios para “bolo”"));
  expect(status.firstChild).toBe(announced);
});

test("a nearby type moves focus to the result instead of announcing it too", () => {
  const type = { categoryId: "saude", subcategoryId: "dentistas", name: "Dentistas", categoryName: "Saúde", examples: ["Sorriso", "Vida"] };
  const { rerender } = render(
    <>
      {heading("/?busca=x", "Nenhum negócio para “x”")}
      <NearbyTypeLink type={type} search="x" />
    </>,
  );
  const link = screen.getByRole("link", { name: /Dentistas.*Sorriso e Vida/u });
  expect(link).toHaveAttribute("href", "/?categoria=saude&subcategoria=dentistas");
  fireEvent.click(link);
  rerender(<>{heading("/?categoria=saude&subcategoria=dentistas", "2 negócios em Dentistas")}</>);
  expect(screen.getByRole("heading", { name: "2 negócios em Dentistas" })).toHaveFocus();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  expect(capture).toHaveBeenCalledExactlyOnceWith("business_mural_filtered", { source_surface: "home", category_id: "saude", subcategory_id: "dentistas" });
});

test("a search answered before the chosen nearby type is announced and keeps the focus", () => {
  const type = { categoryId: "saude", subcategoryId: "dentistas", name: "Dentistas", categoryName: "Saúde", examples: ["Sorriso"] };
  const { rerender } = render(
    <>
      {heading("/?busca=x", "Nenhum negócio para “x”")}
      <NearbyTypeLink type={type} search="x" />
    </>,
  );
  fireEvent.click(screen.getByRole("link"));
  rerender(<>{heading("/?busca=bolo", "2 negócios para “bolo”")}</>);
  expect(screen.getByRole("heading")).not.toHaveFocus();
  expect(screen.getByRole("status")).toHaveTextContent("2 negócios para “bolo”");
});

test("a nearby type opened in another tab leaves the focus of this one alone", () => {
  const type = { categoryId: "saude", subcategoryId: "dentistas", name: "Dentistas", categoryName: "Saúde", examples: ["Sorriso"] };
  const { rerender } = render(
    <>
      {heading("/?busca=x", "Nenhum negócio para “x”")}
      <NearbyTypeLink type={type} search="x" />
    </>,
  );
  fireEvent.click(screen.getByRole("link"), { ctrlKey: true });
  rerender(<>{heading("/?busca=bolo", "2 negócios para “bolo”")}</>);
  expect(screen.getByRole("heading")).not.toHaveFocus();
  expect(screen.getByRole("status")).toHaveTextContent("2 negócios para “bolo”");
});
