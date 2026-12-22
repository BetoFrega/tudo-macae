import { expect, test } from "vitest";
import { isExternalWebLink } from "./externalWebLink";

test.each([
  ["https://example.com/fonte", true],
  ["//example.org/fonte", true],
  ["/noticia/123/outra", false],
  [undefined, false],
])("%s is external: %s", (href, external) => {
  expect(isExternalWebLink(href)).toBe(external);
});
