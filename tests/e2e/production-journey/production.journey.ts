import { expect, test, type Page } from "@playwright/test";
import { click, waitForHydration } from "../_helpers/click";

const site = "https://www.tudomacae.com.br";
const api = "https://tudo-macae-api-production.frega.workers.dev";
const mailbox = "https://tudo-macae-test-mailbox-production.frega.workers.dev";
const token = process.env.SYNTHETIC_JOURNEY_TOKEN ?? "";
// A rerun keeps GITHUB_RUN_ID, so the attempt number gives each retry a fresh account.
const run = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT ?? "1"}` : String(Date.now());
const email = `jornada+${run}@tests.tudomacae.com.br`;
/** The invited newcomer has never had an account, so this journey cannot reuse the owner's. */
const invitedEmail = `jornada+${run}-convite@tests.tudomacae.com.br`;
const password = crypto.randomUUID();
type SeededBusiness = { id: string; title: string; path: string };
/** The Business this run seeded, deleted with the run's accounts when the run ends. */
let seeded: SeededBusiness | undefined;

test.beforeAll(() => {
  if (!token) throw new Error("SYNTHETIC_JOURNEY_TOKEN is required.");
});

/** Plain fetch, not Playwright's request context, whose call log would print the authorization header. */
async function authorized(url: string, method = "GET", body?: unknown) {
  const response = await fetch(url, { method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  if (!response.ok) throw new Error(`${method} ${new URL(url).pathname} answered ${response.status}`);
  return response.json() as Promise<unknown>;
}

async function seededBusiness() {
  seeded ??= await authorized(`${api}/api/jornada/negocios`, "POST") as SeededBusiness;
  return seeded;
}

/**
 * Stands in for Turnstile only on production pages: the stub hands the journey token to
 * the sign-up form, which the API Worker accepts for test-domain accounts.
 */
async function stubTurnstile(page: Page) {
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", async (route) => {
    if (new URL(route.request().frame().url()).origin !== site) return route.abort();
    await route.fulfill({ contentType: "text/javascript", body: `window.turnstile = {
      render(container, options) { setTimeout(() => options.callback(${JSON.stringify(token)})); return "journey"; },
      remove() {},
    };` });
  });
}

/** Leaves analytics and outbound contact apps out of the run. */
async function isolate(page: Page) {
  await page.route(/posthog|t\.tudomacae\.com\.br|wa\.me|api\.whatsapp\.com/u, route => route.abort());
}

function decodePart(part: string) {
  const [head = "", ...rest] = part.split(/\r?\n\r?\n/u);
  const body = rest.join("\n");
  if (/content-transfer-encoding:\s*base64/iu.test(head)) return Buffer.from(body.replace(/\s/gu, ""), "base64").toString("utf8");
  if (/content-transfer-encoding:\s*quoted-printable/iu.test(head))
    return body.replace(/=\r?\n/gu, "").replace(/=([0-9A-F]{2})/giu, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
  return body;
}

/** The newest confirmation link the mailbox received for this run's account. */
async function confirmationLink() {
  let link: string | undefined;
  await expect.poll(async () => {
    const { messages } = await authorized(`${mailbox}/mensagens?para=${encodeURIComponent(email)}`) as { messages: { subject: string; raw: string }[] };
    const text = messages.filter(message => message.subject.includes("Confirme seu e-mail")).map(message => message.raw.split(/^--.*$/mu).map(decodePart).join("\n")).join("\n");
    link = text.match(/https:\/\/www\.tudomacae\.com\.br\/minha-conta\/acao\?[^\s"<>]+/u)?.[0]?.replaceAll("&amp;", "&");
    return Boolean(link);
  }, { timeout: 120_000, intervals: [5_000] }).toBe(true);
  return link!;
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

test.describe.configure({ mode: "serial" });

// Runs after a failed step too, so the run's test data leaves production as soon as the run ends. The
// accounts are created after the seed, so a run that seeded nothing, like the visitor part alone, left nothing.
test.afterAll(async () => {
  if (!seeded) return;
  const cleanups = await Promise.allSettled([{ businessId: seeded.id, email }, { email: invitedEmail }]
    .map(target => authorized(`${api}/api/jornada/limpeza`, "POST", target)));
  const failures = cleanups.filter(result => result.status === "rejected").map(result => result.reason as Error);
  if (failures.length) throw new AggregateError(failures, failures.map(failure => failure.message).join("; "));
});

test("visitante busca um negócio e encontra o contato", async ({ page }) => {
  await isolate(page);
  await page.goto("/");
  await shot(page, "visitante-01-inicio");
  const search = page.getByRole("searchbox").filter({ visible: true }).first();
  await search.fill("pizzaria");
  await search.press("Enter");
  const started = Date.now();
  // The home shows Businesses before any search, so only the heading says these are the search results.
  await expect(page.getByRole("heading", { name: /negócios? para “pizzaria”/u })).toBeVisible({ timeout: 30_000 });
  test.info().annotations.push({ type: "busca (ms)", description: String(Date.now() - started) });
  const result = page.locator("main [data-mural-plate] a[href^='/negocio/']").filter({ visible: true }).first();
  await expect(result).toBeVisible();
  await shot(page, "visitante-02-resultados");
  await click(result);
  await expect(page).toHaveURL(/\/negocio\//u);
  const contact = page.locator("main a[href^='tel:'], main a[href*='wa.me']").filter({ visible: true }).first();
  await contact.scrollIntoViewIfNeeded();
  await expect(contact).toBeVisible();
  await shot(page, "visitante-03-contato");
});

test("dono cria a conta no pedido, confirma o e-mail e envia o pedido", async ({ page }) => {
  await isolate(page);
  await stubTurnstile(page);
  const business = await seededBusiness();
  await page.goto(`${business.path}/reivindicar`);
  await shot(page, "dono-01-pedido");
  await click(page.getByRole("button", { name: "Criar conta ou entrar" }));
  const dialog = page.getByRole("dialog");
  await waitForHydration(dialog.getByRole("textbox", { name: "E-mail" }));
  await dialog.getByRole("textbox", { name: "E-mail" }).fill(email);
  await dialog.getByRole("textbox", { name: "Senha" }).fill(password);
  await dialog.getByRole("checkbox").check();
  await shot(page, "dono-02-criar-conta");
  await click(dialog.getByRole("button", { name: "Criar conta" }));
  await expect(page.getByText(/volte a esta página para enviar o pedido/u)).toBeVisible();
  await shot(page, "dono-03-espera-confirmacao");

  const link = await confirmationLink();
  // Evaluate keeps the one-time link out of Playwright step titles.
  await page.evaluate(url => window.location.assign(url), link);
  await expect(page.getByRole("heading", { name: "E-mail confirmado", exact: true }).filter({ visible: true })).toBeVisible();
  await shot(page, "dono-04-email-confirmado");
  for (let attempt = 0; attempt < 2 && !(await page.getByRole("button", { name: "Enviar pedido" }).isVisible()); attempt++)
    await click(page.getByRole("link", { name: "Continuar o pedido" }).filter({ visible: true }));

  await expect(page.getByRole("heading", { name: `Assumir a página de ${business.title}`, level: 1 })).toBeVisible();
  await waitForHydration(page.getByLabel("Seu nome"));
  await page.getByLabel("Seu nome").fill("Jornada de Teste");
  await page.getByLabel("Pelo CNPJ do negócio").check();
  await page.getByLabel("CNPJ do negócio", { exact: true }).fill("11.222.333/0001-81");
  await shot(page, "dono-05-pedido-pronto");
  await click(page.getByRole("button", { name: "Enviar pedido" }));
  await expect(page.getByRole("status").filter({ hasText: "Seu pedido está em análise" })).toBeVisible();
  await shot(page, "dono-06-pedido-enviado");
});

test("pessoa com a conta confirmada publica um Anúncio", async ({ page }) => {
  await isolate(page);
  await stubTurnstile(page);
  await page.goto("/publicar");
  const title = page.getByRole("textbox", { name: /Título do anúncio/iu });
  // A value typed before React hydrates the controlled form is reset.
  await waitForHydration(title);
  await title.fill(`Teste Jornada ${run} (não é um anúncio real)`);
  await page.locator("select").nth(0).selectOption({ label: "Serviços" });
  await page.locator("select").nth(1).selectOption({ label: "Consultoria empresarial" });
  await page.getByRole("textbox", { name: /Texto do anúncio/iu }).fill("Anúncio fictício do teste automático do Tudo Macaé. Ele é apagado sozinho em 24 horas.");
  await shot(page, "anuncio-01-preenchido");
  await click(page.getByRole("button", { name: "Continuar", exact: true }));
  const signIn = page.getByRole("dialog");
  if (await signIn.isVisible().catch(() => false)) {
    await signIn.getByRole("textbox", { name: "E-mail" }).fill(email);
    await signIn.getByRole("textbox", { name: "Senha" }).fill(password);
    await click(signIn.getByRole("button", { name: "Entrar", exact: true }));
  }
  const profileName = page.getByRole("textbox", { name: "Nome do anunciante" }).filter({ visible: true });
  // After sign-in the page loads the account's profiles and saves the draft before this step opens.
  const signedIn = Date.now();
  await expect(profileName).toBeVisible();
  console.log(`profile step opened ${Date.now() - signedIn} ms after sign-in`);
  await profileName.fill("Jornada de Teste");
  await page.getByRole("textbox", { name: "Telefone 1", exact: true }).filter({ visible: true }).fill("2200000000");
  await page.getByRole("radio", { name: "Meu perfil pessoal", exact: true }).filter({ visible: true }).check();
  await shot(page, "anuncio-02-perfil");
  await click(page.getByRole("button", { name: /^(Criar|Salvar) perfil$/u }).filter({ visible: true }));
  // A refused profile save keeps this button away; click() alone would wait out the whole test.
  await expect(page.getByRole("button", { name: "Publicar anúncio", exact: true }).filter({ visible: true })).toBeVisible();
  await click(page.getByRole("button", { name: "Publicar anúncio", exact: true }).filter({ visible: true }));
  await expect(page.getByRole("heading", { name: "Seu anúncio está publicado" }).filter({ visible: true })).toBeVisible();
  await shot(page, "anuncio-03-publicado");
});

test("convidado abre o convite, publica o negócio pela prévia e cria a arte para story", async ({ page }) => {
  await isolate(page);
  await stubTurnstile(page);
  const referrer = await seededBusiness();
  await page.goto(`/negocios?indicacao=${referrer.id}&utm_source=whatsapp&utm_medium=indicacao&utm_campaign=convite-negocio`);
  await shot(page, "convite-01-chegada");
  // Words only this run writes, to see that nothing leaves the device before the person publishes.
  const marker = `zqx${run.replaceAll("-", "")}`;
  const businessName = `Teste Convite ${run} ${marker} (não é um negócio real)`;
  const sent: string[] = [];
  page.on("request", request => sent.push(`${decodeURIComponent(request.url())} ${request.postData() ?? ""}`));
  await click(await waitForHydration(page.getByRole("banner").getByRole("button", { name: "Cadastrar negócio ou serviço", exact: true }).filter({ visible: true })));

  const name = page.getByLabel("Qual é o nome do seu negócio, ou o seu?");
  await waitForHydration(name);
  await name.fill(businessName);
  await name.press("Enter");
  const whatsapp = page.getByLabel("Qual é o seu WhatsApp?");
  await whatsapp.fill("2200000000");
  await whatsapp.press("Enter");
  await page.getByLabel("O que você vende ou faz?").fill(`Faço bolo por encomenda. Teste automático ${marker}, não é um negócio real.`);
  await click(page.getByRole("button", { name: "Continuar", exact: true }));
  await click(page.getByRole("button", { name: "Pular", exact: true }));
  await expect(page.getByRole("heading", { name: "Esta é a sua página", exact: true })).toBeVisible();
  await shot(page, "convite-02-pagina-pronta");
  await click(page.getByRole("button", { name: "Gostei, quero publicar grátis" }));
  await click(page.getByRole("button", { name: "Criar a conta ou entrar" }));

  const dialog = page.getByRole("dialog");
  await waitForHydration(dialog.getByRole("textbox", { name: "E-mail" }));
  await dialog.getByRole("textbox", { name: "E-mail" }).fill(invitedEmail);
  await dialog.getByRole("textbox", { name: "Senha" }).fill(password);
  await dialog.getByRole("checkbox").check();
  await shot(page, "convite-03-criar-conta");
  await click(dialog.getByRole("button", { name: "Criar conta", exact: true }));

  const suggestion = page.getByRole("radio", { name: "Doces" });
  await waitForHydration(suggestion);
  await expect(suggestion).not.toBeChecked();
  await shot(page, "convite-04-tipo-sugerido");
  expect(sent.filter(request => request.includes(marker))).toEqual([]);
  await suggestion.check();
  await click(page.getByRole("button", { name: "Publicar minha página" }));

  await expect(page).toHaveURL(/\/minha-conta\/perfis\/[^/]+\/concluido\?origem=previa$/u);
  await expect(page.getByRole("heading", { name: "Sua página está no ar" }).filter({ visible: true })).toBeVisible();
  // Only the invite's cookie, read when the Business is created, gives the welcome points that open the art.
  const progress = page.getByRole("region", { name: `Próximos passos de ${businessName}` }).filter({ visible: true });
  await expect(progress.getByText("10 pontos", { exact: true })).toBeVisible();
  await shot(page, "convite-05-pontos");
  const kit = page.getByRole("region", { name: `Divulgação de ${businessName}` }).filter({ visible: true });
  await kit.scrollIntoViewIfNeeded();
  const download = page.waitForEvent("download");
  await click(kit.getByRole("button", { name: "Criar arte para story" }));
  await (await download).saveAs(test.info().outputPath("convite-06-arte-para-story.png"));
  await expect(kit.getByRole("status")).toContainText("Arte pronta");
  await shot(page, "convite-07-arte-pronta");
});
