import { mkdirSync } from "node:fs";
import type { Page, TestInfo } from "@playwright/test";
import { playwrightTarget } from "../../../bin/playwrightTarget";
import { expect, test } from "../_helpers/fixtures";
import { click, waitForHydration } from "../_helpers/click";
import { pageObject } from "../_helpers/fixtures/POMs/pageObject";
import { deleteProfileFixture } from "../../_helpers/auth/db/deleteFixtureDocuments";
import { makeRandomString } from "../../_helpers/makeRandomString";

const callback = "https://claude.ai/api/mcp/auth_callback";

async function capture(page: Page, testInfo: TestInfo, name: string) {
  const directory = testInfo.outputPath("journey");
  mkdirSync(directory, { recursive: true });
  const path = `${directory}/${name}.png`;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

async function pkce() {
  const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url");
  return { verifier, challenge };
}

test("administrador conecta o Claude e publica um Negócio reivindicável pelo MCP", async ({
  page, adminUserCredentials, categoryFixture,
}, testInfo) => {
  // The fixture authority names the canonical origin; every call stays on the local app by path.
  const local = (url: string) => new URL(new URL(url).pathname, playwrightTarget().origin).href;
  const title = `Imobiliária Conectada ${makeRandomString()}`;
  let profileId: string | undefined;

  await test.step("o Claude descobre o servidor e se registra", async () => {
    const refused = await page.request.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    expect(refused.status()).toBe(401);
    expect(refused.headers()["www-authenticate"]).toContain("/.well-known/oauth-protected-resource/api/mcp\"");
  });
  const { resource } = await (await page.request.get("/.well-known/oauth-protected-resource/api/mcp")).json() as { resource: string };
  const metadata = await (await page.request.get("/.well-known/oauth-authorization-server/api/auth")).json() as { authorization_endpoint: string; token_endpoint: string; registration_endpoint: string };
  const registration = await page.request.post(local(metadata.registration_endpoint), {
    data: { client_name: "Claude", redirect_uris: [callback], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] },
  });
  expect(registration.status()).toBe(201);
  const { client_id: clientId } = await registration.json() as { client_id: string };
  const { verifier, challenge } = await pkce();
  const authorize = new URL(local(metadata.authorization_endpoint));
  for (const [name, value] of Object.entries({ response_type: "code", client_id: clientId, redirect_uri: callback, code_challenge: challenge, code_challenge_method: "S256", state: "estado", resource, scope: "offline_access" }))
    authorize.searchParams.set(name, value);

  let code: string | null = null;
  await page.route("https://claude.ai/**", async (route) => {
    code = new URL(route.request().url()).searchParams.get("code");
    await route.fulfill({ contentType: "text/html", body: "<p>Conectado ao Claude</p>" });
  });

  const view = pageObject(page);
  await test.step("o administrador entra e permite o acesso", async () => {
    await page.goto(authorize.href);
    await page.waitForURL(url => url.pathname === "/conectar");
    await capture(page, testInfo, "01-conectar-pede-login");
    await click(view.getByRole("button", { name: "Entrar ou criar conta" }));
    await view.getByLabel("E-mail").fill(adminUserCredentials.email);
    await view.getByLabel("Senha", { exact: true }).fill(adminUserCredentials.password);
    await capture(page, testInfo, "02-login");
    await click(view.getByRole("button", { name: "Entrar", exact: true }));
    await page.waitForURL(url => url.pathname === "/conectar/permitir");
    await expect(view.getByRole("heading", { name: "Conectar o Claude ao Tudo Macaé" })).toBeVisible();
    await expect(view.getByText(/volta para claude\.ai/)).toBeVisible();
    await capture(page, testInfo, "03-consentimento");
    await click(await waitForHydration(view.getByRole("button", { name: "Permitir", exact: true })));
    await page.waitForURL(url => url.href.startsWith(callback));
    expect(code).toBeTruthy();
  });

  const token = await page.request.post(local(metadata.token_endpoint), {
    form: { grant_type: "authorization_code", code: code!, redirect_uri: callback, client_id: clientId, code_verifier: verifier, resource },
  });
  expect(token.status()).toBe(200);
  const { access_token: accessToken } = await token.json() as { access_token: string };
  const call = async (name: string, args: Record<string, unknown>) => {
    const response = await page.request.post("/api/mcp", {
      headers: { authorization: `Bearer ${accessToken}` },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    });
    expect(response.status()).toBe(200);
    return (await response.json() as { result: { structuredContent: Record<string, unknown>; isError: boolean } }).result;
  };

  try {
    await test.step("a ferramenta cria o Negócio e devolve o recibo", async () => {
      const created = await call("create_claimable_business", {
        title, description: "Imóveis à venda em Macaé.", contacts: [{ number: "22999274196", isWhatsapp: true }],
        activityAreas: [{ categoryId: categoryFixture.category.id, subcategoryId: categoryFixture.subcategory.id }],
        sourceUrl: "https://example.com/imobiliaria", idempotencyKey: `e2e-${title}`,
      });
      expect(created).toMatchObject({ isError: false, structuredContent: { outcome: "created", replayed: false } });
      profileId = created.structuredContent.profileId as string;
      await page.goto(created.structuredContent.path as string);
      await expect(view.getByRole("heading", { name: title, level: 1 })).toBeVisible();
      await capture(page, testInfo, "04-negocio-publicado");
    });
  }
  finally {
    if (profileId) await deleteProfileFixture(profileId);
  }
});
