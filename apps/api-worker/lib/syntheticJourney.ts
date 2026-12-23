import { z } from "zod";
import { AdvertiserProfileAdministrationError, type AdvertiserProfileMutationResult } from "@tudomacae/advertiser-identity/administration";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import type { IdentityDeletionPreview } from "@tudomacae/advertiser-identity/identityDeletion";
import { colocationCache } from "./classifiedsCanonical";
import type { ClassifiedsActor } from "./classifiedsCapabilities";
import { classifiedsCapabilitiesFor } from "./classifiedsHttp";
import { deleteSyntheticAccount, readExpiredSyntheticAccountIds, readSyntheticAccountId } from "./db/identityAccounts";
import { deleteAccountFavorites } from "./db/classifiedsFavorites";
import { deleteAccountOffersConsent } from "./db/classifiedsOffersConsents";
import { createSyntheticJourneyFixtureStore } from "./db/syntheticJourneyFixtures";
import { sameSecret, syntheticJourneyDomain, type HumanChallengeEnv } from "./humanChallenge";
import type { WorkerDependencies } from "./workerDependencies";

export const syntheticJourneyBusinessPath = "/api/jornada/negocios";
export const syntheticJourneyCleanupPath = "/api/jornada/limpeza";
/** Everything a production journey leaves behind is deleted by the first hourly run after this. */
const lifetimeMs = 24 * 60 * 60 * 1000;
/** Each hourly run removes at most this many seeded Businesses and as many accounts; a backlog drains over later runs. */
const expiryBatch = 10;
/**
 * Never a person: it owns no account, so no session can act as it, and it exists only inside this module.
 * Its test-domain address marks what it creates as test data, as for the journey's own accounts.
 */
const journeyActor: ClassifiedsActor = { uid: "synthetic-journey", admin: true, editor: false, email: `jornada${syntheticJourneyDomain}`, channel: "administration" };
const journeyArea = { categorySlug: "servicos", subcategorySlug: "consultoria-empresarial" };

type JourneyEnv = Env & Pick<HumanChallengeEnv, "SYNTHETIC_JOURNEY_TOKEN">;

function journeyClassifieds(request: Request, env: Env, accounts: D1Database, dependencies: WorkerDependencies) {
  const persistence = dependencies.classifiedsPersistence?.(env);
  if (!persistence) return undefined;
  const database = dependencies.classifiedsDatabase?.(env);
  const as = (actor: ClassifiedsActor) => classifiedsCapabilitiesFor(actor, {
    request, env, accounts, persistence, database,
    photoUrl: dependencies.classifiedsPhotoUrl, photos: dependencies.classifiedsPhotos?.(env), offeringFlag: dependencies.classifiedsOfferingFlag?.(env),
    canonicalCache: colocationCache(), searchChanges: dependencies.siteSearchChanges?.(env),
  });
  return { persistence, database, as, classifieds: as(journeyActor) };
}
type ComposedJourney = NonNullable<ReturnType<typeof journeyClassifieds>>;
type JourneyClassifieds = ComposedJourney["classifieds"];

/** Fixed text only: nothing the caller sends reaches the public page. The number is unassigned (Brazilian numbers never start with 0 after the area code). */
function businessTemplate(now: number, area: { categoryId: string; subcategoryId: string }) {
  const stamp = new Date(now).toISOString().slice(0, 16).replace("T", " ");
  return {
    title: `Teste Jornada ${stamp} (não é um negócio real)`,
    description: "Página fictícia criada pelo teste automático do Tudo Macaé. Ela é apagada sozinha em 24 horas.",
    contacts: [{ number: `2200${String(Math.floor(now / 1000) % 1_000_000).padStart(6, "0")}`, isWhatsapp: false }],
    activityAreas: [area],
    sourceUrl: "https://www.tudomacae.com.br/",
    idempotencyKey: `synthetic-journey-${now}`,
  };
}

/** 404 while SYNTHETIC_JOURNEY_TOKEN is unset or for another method, 401 to any other bearer; undefined admits the request. */
async function refusal(request: Request, env: JourneyEnv) {
  const expected = env.SYNTHETIC_JOURNEY_TOKEN;
  if (!expected || request.method !== "POST") return new Response(null, { status: 404 });
  const presented = request.headers.get("authorization")?.replace(/^Bearer /u, "");
  if (!presented || !(await sameSecret(presented, expected))) return new Response(null, { status: 401 });
  return undefined;
}

/** Creates one claimable Business from a fixed template for a production journey to claim. */
export async function serveSyntheticJourneyBusiness(request: Request, env: JourneyEnv, dependencies: WorkerDependencies & { authenticationDatabase: D1Database }) {
  const refused = await refusal(request, env);
  if (refused) return refused;
  const composed = journeyClassifieds(request, env, dependencies.authenticationDatabase, dependencies);
  if (!composed) return new Response(null, { status: 503 });
  const now = Date.now();
  const area = await composed.classifieds.read("subcategories.resolve", journeyArea) as { categoryId: string; subcategoryId: string } | null;
  if (!area) throw new Error("The journey's Activity Area no longer exists.");
  const template = businessTemplate(now, area);
  const created = await composed.classifieds.write("profiles.admin.create", template) as AdvertiserProfileMutationResult;
  const expiresAt = now + lifetimeMs;
  try {
    await createSyntheticJourneyFixtureStore(composed.persistence).register(created.profileId, expiresAt);
  }
  catch (error) {
    // An unregistered Business would never expire, so it goes before the failure is reported.
    await deleteIdentity(composed.classifieds, created.profileId);
    throw error;
  }
  console.info(JSON.stringify({ event: "synthetic_journey.business.created", service: "api-worker", environment: env.WORKERS_ENVIRONMENT ?? "unknown", outcome: "created", profileId: created.profileId }));
  return Response.json({ id: created.profileId, title: template.title, path: businessCanonicalPath({ id: created.profileId, title: template.title }), expiresAt },
    { status: 201, headers: { "cache-control": "private, no-store" } });
}

/** Deletes a Perfil or Negócio with its Anúncios through the administrators' identity deletion; an absent one counts as deleted. */
async function deleteIdentity(classifieds: JourneyClassifieds, id: string) {
  let preview: IdentityDeletionPreview;
  try {
    preview = await classifieds.read("profiles.identity.preview", { id }) as IdentityDeletionPreview;
  }
  catch (error) {
    if (error instanceof AdvertiserProfileAdministrationError && error.code === "notFound") return;
    throw error;
  }
  await classifieds.write("profiles.identity.delete", { id, confirmationToken: preview.confirmationToken, confirmedTitle: preview.title,
    reason: "Massa de teste da jornada em produção expirou.", idempotencyKey: `synthetic-journey-expiry-${id}` });
}

const ownedProfiles = z.array(z.object({ id: z.string() }));

/**
 * Only the owner may read or delete an unpublished Anúncio, so the journey deletes the account's drafts as
 * that test account; administrators see published Anúncios only.
 */
async function deleteAccountDrafts({ as }: ComposedJourney, userId: string) {
  const owner = as({ uid: userId, admin: false, editor: false, email: journeyActor.email, emailVerified: true, channel: "administration" });
  for (const draft of ownedProfiles.parse(await owner.read("publications.mine", null))) await owner.write("publications.delete", { id: draft.id });
}

async function deleteAccountData(composed: ComposedJourney, userId: string) {
  const { classifieds, database } = composed;
  if (!database) throw new Error("Deleting a journey account's favorites needs the Classifieds database.");
  await deleteAccountDrafts(composed, userId);
  for (const profile of ownedProfiles.parse(await classifieds.read("profiles.forOwner", { userId }))) await deleteIdentity(classifieds, profile.id);
  for (const ad of ownedProfiles.parse(await classifieds.read("ads.forOwner", { userId }))) await classifieds.write("ads.delete", { id: ad.id });
  await deleteAccountFavorites(database, userId);
  await deleteAccountOffersConsent(database, userId);
}

/** Runs every removal, logs each failure under its own target and fails the run if any failed. */
async function removeEach(env: Env, target: "business" | "account", ids: string[], remove: (id: string) => Promise<void>) {
  const failures = (await Promise.allSettled(ids.map(remove))).filter(result => result.status === "rejected");
  const base = { service: "api-worker", environment: env.WORKERS_ENVIRONMENT ?? "unknown", target };
  if (ids.length > failures.length) console.info(JSON.stringify({ ...base, event: "synthetic_journey.expiry", outcome: "completed", count: ids.length - failures.length }));
  if (failures.length) {
    console.error(JSON.stringify({ ...base, event: "synthetic_journey.expiry", outcome: "failed", count: failures.length }));
    throw failures[0]!.reason;
  }
}

/** Hourly: deletes seeded Businesses and journey accounts (with their Perfis and Anúncios) older than the lifetime. */
export async function expireSyntheticJourney(dependencies: WorkerDependencies, env: Env, now: number) {
  const accounts = dependencies.journeyAccounts?.(env);
  if (!accounts || (await dependencies.classifiedsQualification?.().catch(() => false)) !== true) return;
  const persistence = dependencies.classifiedsPersistence?.(env);
  if (!persistence) return;
  const fixtures = createSyntheticJourneyFixtureStore(persistence);
  const [businessIds, accountIds] = await Promise.all([fixtures.expired(now, expiryBatch), readExpiredSyntheticAccountIds(accounts, now - lifetimeMs, expiryBatch)]);
  if (!businessIds.length && !accountIds.length) return;
  const request = new Request(new URL("/", env.PUBLIC_APP_ORIGIN), { headers: { "x-request-id": crypto.randomUUID() } });
  const composed = journeyClassifieds(request, env, accounts, dependencies)!;
  const { classifieds } = composed;
  const businesses = removeEach(env, "business", businessIds, async (id) => {
    await deleteIdentity(classifieds, id);
    await fixtures.release(id);
  });
  const users = removeEach(env, "account", accountIds, async (id) => {
    await deleteAccountData(composed, id);
    await deleteSyntheticAccount(accounts, id);
  });
  const failure = (await Promise.allSettled([businesses, users])).find(result => result.status === "rejected");
  if (failure) throw failure.reason;
}

const cleanupInput = z.strictObject({ businessId: z.string().min(1).max(256).optional(), email: z.string().max(320).optional() });

/**
 * Deletes, when a journey ends, the Business it seeded and its test account with that account's Perfis and
 * Anúncios. Only a registered seeded Business and a test-domain account qualify, so the token cannot delete
 * real data; anything else, or anything already gone, is reported as absent. The hourly expiry stays the backstop.
 */
export async function serveSyntheticJourneyCleanup(request: Request, env: JourneyEnv, dependencies: WorkerDependencies & { authenticationDatabase: D1Database }) {
  const refused = await refusal(request, env);
  if (refused) return refused;
  const input = cleanupInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  const composed = journeyClassifieds(request, env, dependencies.authenticationDatabase, dependencies);
  if (!composed) return new Response(null, { status: 503 });
  const { classifieds, persistence } = composed;
  const fixtures = createSyntheticJourneyFixtureStore(persistence);
  const { businessId, email } = input.data;
  const business = businessId && await fixtures.registered(businessId)
    ? await deleteIdentity(classifieds, businessId).then(() => fixtures.release(businessId)).then(() => "deleted" as const)
    : "absent" as const;
  const accountId = email ? await readSyntheticAccountId(dependencies.authenticationDatabase, email) : undefined;
  const account = accountId
    ? await deleteAccountData(composed, accountId).then(() => deleteSyntheticAccount(dependencies.authenticationDatabase, accountId)).then(() => "deleted" as const)
    : "absent" as const;
  console.info(JSON.stringify({ event: "synthetic_journey.cleanup", service: "api-worker", environment: env.WORKERS_ENVIRONMENT ?? "unknown", outcome: "completed", business, account }));
  return Response.json({ business, account }, { headers: { "cache-control": "private, no-store" } });
}
