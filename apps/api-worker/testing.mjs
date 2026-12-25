import { Miniflare, Response as RuntimeResponse } from "miniflare";
import { execFileSync } from "node:child_process";
import { createFixtureController } from "./testingController.mjs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
/** Each context's D1 database applies its own migration sequence (docs/adr/0045-separate-api-worker-databases.md). */
async function migrateDatabases(runtime, directory) {
  for (const [binding, migrations] of [["AUTHENTICATION_DB", "migrations"], ["CLASSIFIEDS_DB", "migrations-classifieds"], ["EDITORIAL_DB", "migrations-editorial"]]) {
    const migrated = await runtime.getD1Database(binding);
    for (const file of (await readdir(join(directory, migrations))).filter(file => file.endsWith(".sql")).sort())
      await migrated.exec(await readFile(join(directory, migrations, file), "utf8"));
  }
}
/**
 * Stands in for the `ArticleIndexWriter` entrypoint of `apps/public-article-index`, so a Blog save confirms its
 * distribution. Without this binding every save answers `unconfirmed`. The index's version rules and an unbound or
 * failing index are covered by `tests/editorialBlogDistribution.runtime.test.ts`.
 */
function articleIndexWriter(directory) {
  const contents = `import { WorkerEntrypoint } from "cloudflare:workers";
export class ArticleIndexWriter extends WorkerEntrypoint {
  summaries() { return []; }
  publish() { return "confirmed"; }
  retire() { return "confirmed"; }
}
export default { fetch: () => new Response(null, { status: 404 }) };`;
  return {
    name: "article-index-writer",
    compatibilityDate: "2026-09-25",
    manifest: { mainModule: "articleIndexWriter.js", modulesRoot: directory, modules: { "articleIndexWriter.js": { type: "esm", contents } } },
  };
}
/** Blog and Media over the editorial D1, with Hosted Images faked on R2 as in the runtime tests. */
function editorialBindings(mediaUploadOrigin, publicOrigin) {
  return {
    EDITORIAL_DB: { type: "d1", id: "editorial-e2e" },
    ARTICLE_INDEX: { type: "worker", worker: "article-index-writer", exportName: "ArticleIndexWriter" },
    MEDIA_HOSTED: { type: "r2", name: "editorial-media" },
    // The browser uploads to the app it is on, which is not the canonical origin outside production.
    MEDIA_UPLOAD_ORIGIN: { type: "json", value: mediaUploadOrigin ?? publicOrigin },
  };
}
/** Stands in for Meta's API: takes every message, except one to a number that ends in 0000. The accepted id repeats the reply's own. */
async function answerAsWhatsapp(request) {
  const { to, biz_opaque_callback_data: replyId } = await request.json();
  return to?.endsWith("0000")
    ? RuntimeResponse.json({ error: { code: 131026 } }, { status: 400 })
    : RuntimeResponse.json({ messages: [{ id: `wamid.${replyId}` }] });
}
export async function startAuthenticationFixture({
  publicOrigin,
  configurationFile,
  offeringFlagHost,
  mediaUploadOrigin,
}) {
  const directory = await mkdtemp(join(tmpdir(), "authentication-e2e-"));
  let runtime;
  let controller;
  const messages = [];
  // Any HTTP caller presenting it is treated as the web Worker's service binding.
  const serviceToken = `fixture-${crypto.randomUUID()}`;
  try {
    // `pnpm run` refuses the symlinked `node_modules` of a Stryker sandbox.
    execFileSync(
      process.execPath,
      ["build.mjs", "--outdir", directory, "--entry", "tests/fixtureWorker.ts"],
      {
        cwd: import.meta.dirname,
        // `build.mjs` calls `wrangler` by name.
        env: { ...process.env, PATH: `${join(import.meta.dirname, "node_modules/.bin")}${delimiter}${process.env.PATH}` },
        stdio: "pipe",
      },
    );
    const bundle = (await readdir(directory)).find(name =>
      name.endsWith(".js"),
    );
    if (!bundle) throw new Error("Authentication fixture bundle missing");
    const options = {
      workers: [
        {
          config: {
            name: "authentication-e2e",
            compatibilityDate: "2026-09-25",
            compatibilityFlags: ["nodejs_compat"],
            env: {
              TEST_SERVICE_TOKEN: { type: "json", value: serviceToken },
              OFFERING_FLAGS: {
                type: "fetcher",
                handler: async (request) => {
                  if (!offeringFlagHost) return new RuntimeResponse(null, { status: 503 });
                  const response = await fetch(new URL(new URL(request.url).pathname + new URL(request.url).search, offeringFlagHost), { method: request.method, headers: request.headers, body: await request.text(), signal: AbortSignal.timeout(1500) });
                  return new RuntimeResponse(await response.text(), { status: response.status, headers: response.headers });
                },
              },
              MAILBOX: {
                type: "fetcher",
                handler: async (request) => {
                  messages.push(await request.json());
                  return new RuntimeResponse(null, { status: 200 });
                },
              },
              AUTHENTICATION_DB: { type: "d1", id: "authentication-e2e" },
              CLASSIFIEDS_DB: { type: "d1", id: "classifieds-e2e" },
              ...editorialBindings(mediaUploadOrigin, publicOrigin),
              IMAGES: { type: "images" },
              PHOTOS: { type: "r2", name: "classifieds-photos" },
              BUSINESS_CLAIM_PHOTOS: { type: "r2", name: "business-claim-photos" },
              PUBLIC_APP_ORIGIN: { type: "json", value: publicOrigin },
              BETTER_AUTH_SECRET: {
                type: "json",
                value: "disposable-authentication-e2e-secret-only",
              },
              EMAIL_FROM: { type: "json", value: "conta@tudomacae.com.br" },
              // Fixture sign-ups carry no Turnstile token; any other value enforces it.
              TURNSTILE_ENFORCEMENT: { type: "json", value: "off" },
              // The disposable WhatsApp receiver; tests sign their own webhook deliveries with this secret.
              WHATSAPP_APP_SECRET: { type: "json", value: "disposable-whatsapp-app-secret" },
              WHATSAPP_VERIFY_TOKEN: { type: "json", value: "disposable-whatsapp-verify-token" },
              WHATSAPP_PHONE_NUMBER_ID: { type: "json", value: "100000000000001" },
              WHATSAPP_RECEIVER_NUMBER: { type: "json", value: "552231880088" },
              WHATSAPP_ACCESS_TOKEN: { type: "json", value: "disposable-whatsapp-access-token" },
              WHATSAPP_API: { type: "fetcher", handler: answerAsWhatsapp },
            },
            manifest: {
              mainModule: bundle,
              modules: {
                [bundle]: {
                  contents: await readFile(join(directory, bundle), "utf8"),
                  type: "esm",
                },
              },
              modulesRoot: directory,
            },
          },
        },
        { config: articleIndexWriter(directory) },
      ],
    };
    runtime = new Miniflare(options);
    const origin = (await runtime.ready).origin;
    await migrateDatabases(runtime, directory);
    const database = await runtime.getD1Database("AUTHENTICATION_DB");
    await database
      .prepare(
        "UPDATE authentication_authority SET phase='active' WHERE singleton=1",
      )
      .run();
    controller = createFixtureController({
      runtime,
      database,
      classifiedsDatabase: await runtime.getD1Database("CLASSIFIEDS_DB"),
      editorialDatabase: await runtime.getD1Database("EDITORIAL_DB"),
      origin,
      publicOrigin,
      messages,
    });
    await new Promise((resolve, reject) => {
      controller.once("error", reject);
      controller.listen(0, "127.0.0.1", resolve);
    });
    const controllerOrigin = `http://127.0.0.1:${controller.address().port}`;
    const environment = {
      AUTHENTICATION_API_URL: origin,
      AUTHENTICATION_TEST_SERVICE_TOKEN: serviceToken,
    };
    await writeFile(
      configurationFile,
      JSON.stringify({ controllerOrigin, ...environment }),
      { mode: 0o600 },
    );
    return {
      env: environment,
      async close() {
        await new Promise(resolve => controller.close(resolve));
        await runtime.dispose();
        await rm(directory, { recursive: true, force: true });
        await rm(configurationFile, { force: true });
      },
    };
  }
  catch (error) {
    if (controller) await new Promise(resolve => controller.close(resolve));
    await runtime?.dispose();
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
