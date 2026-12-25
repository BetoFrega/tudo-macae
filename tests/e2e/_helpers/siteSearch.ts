import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { expect } from "./fixtures";
import { pageObject } from "./fixtures/POMs/pageObject";
import { E2E_SITE_SEARCH_FAKE_PATH } from "../../../bin/e2eStack";
import type { SiteSearchFakeReply } from "../bin/siteSearchFake";

async function fakeUrl() {
  return (JSON.parse(await readFile(E2E_SITE_SEARCH_FAKE_PATH, "utf8")) as { url: string }).url;
}

/** The fake serves every worker and keeps each reply, so `query` must be unique to the test. */
export async function scriptReply(query: string, reply: SiteSearchFakeReply) {
  const response = await fetch(`${await fakeUrl()}/__replies`, {
    method: "PUT",
    body: JSON.stringify({ query, reply }),
  });
  expect(response.status).toBe(204);
}

export function headerSearch(page: Page) {
  return pageObject(page).getByRole("banner").getByRole("search", { name: "Buscar no Tudo Macaé" });
}
