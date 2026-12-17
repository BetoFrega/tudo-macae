// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CANONICAL_APP_ORIGIN } from "./appOrigin";
import { productionWebWorkerVariables } from "../web-worker/productionVariables";

describe("CANONICAL_APP_ORIGIN", () => {
  it("is the origin the production web Worker is given", () => {
    expect(productionWebWorkerVariables.PUBLIC_APP_ORIGIN).toBe(CANONICAL_APP_ORIGIN);
  });
});
