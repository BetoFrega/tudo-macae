import { expect, test } from "vitest";
import { claimPreviewPathsOf } from "./claimPreviewPathsOf";

test("only results of Businesses listed without an owner lead to the comparison, by their current name (TDM-026 v1)", () => {
  const results = [
    { type: "business" as const, path: "/negocio/free/nome-antigo", title: "Nome antigo", snippet: "" },
    { type: "business" as const, path: "/negocio/owned/padaria", title: "Padaria", snippet: "" },
    { type: "business" as const, path: "/negocio/hidden/bar", title: "Bar", snippet: "" },
    { type: "ad" as const, path: "/anuncio/free/bolo", title: "Bolo", snippet: "" },
  ];
  const listed = [
    { id: "free", title: "Café com Arte", activityAreas: [], isClaimable: true as const },
    { id: "owned", title: "Padaria", activityAreas: [] },
  ];

  expect(claimPreviewPathsOf(results, listed)).toEqual({ "/negocio/free/nome-antigo": "/negocio/free/cafe-com-arte/esta-pagina-e-sua?origem=site_search" });
});
