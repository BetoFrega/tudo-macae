import { classifiedsFailureCause } from "../diagnostics";
import type { BusinessInvitationStage } from "@tudomacae/advertiser-identity/businessInvitation";
import type { WorkerDependencies } from "./workerDependencies";
import { businessInvitationRemindersReleased, businessInvitationsReleased } from "./businessClaimRelease";
import { purgeTrashedIdentities } from "./identityTrashPurge";

/** Invitations per hourly run; a small batch keeps a new sender's volume gradual. */
const businessInvitationsPerRun = 10;

function maintenanceEvent(env: Env, event: string, operationId: string) {
  return {
    event, service: "api-worker", environment: env.WORKERS_ENVIRONMENT ?? "unknown",
    release: env.CF_VERSION_METADATA?.id ?? "unknown", operationId,
  };
}

async function isQualified(dependencies: WorkerDependencies) {
  try {
    return (await dependencies.classifiedsQualification?.()) === true;
  }
  catch {
    // An unavailable preparation control keeps maintenance closed.
    return false;
  }
}

/** Logs a task's failure under its own event and rethrows it; `run` returns the fields of a completion worth logging. */
async function runTask(env: Env, event: string, operationId: string, run: () => Promise<Record<string, unknown> | undefined>) {
  try {
    const completed = await run();
    if (completed) console.info(JSON.stringify({ ...maintenanceEvent(env, event, operationId), outcome: "completed", ...completed }));
  }
  catch (error) {
    console.error(JSON.stringify({ ...maintenanceEvent(env, event, operationId), outcome: "failed", causeCode: classifiedsFailureCause(error) }));
    throw error;
  }
}

function sweepPhotos(dependencies: WorkerDependencies, env: Env, operationId: string) {
  const photos = dependencies.classifiedsPhotos;
  if (!photos) return;
  return runTask(env, "classifieds.photos.sweep", operationId, async () => {
    const result = await photos(env, { sweepOperationId: operationId }).sweep(25);
    return result.attempted || result.pending ? result : undefined;
  });
}

/** Audits carry their own `expiresAt`; nothing else deletes them once Classifieds data lives in D1. */
function expireAudits(dependencies: WorkerDependencies, env: Env, operationId: string, now: number) {
  const persistence = dependencies.classifiedsPersistence;
  if (!persistence) return;
  return runTask(env, "classifieds.audits.expiry", operationId, async () => {
    const expired = await persistence(env).expireAudits(now);
    return expired ? { expired } : undefined;
  });
}

/** Writes the day's sanitized supply snapshot on the first hourly run of each Macaé day. */
function exportSupplySnapshot(dependencies: WorkerDependencies, env: Env, operationId: string, now: number) {
  const snapshot = dependencies.classifiedsSupplySnapshot;
  if (!snapshot) return;
  return runTask(env, "classifieds.supply.snapshot", operationId, async () => {
    const result = await snapshot(env)?.run(now);
    return result?.written ? result : undefined;
  });
}

/** Sends the next batch of one invitation stage while its release flags are on. */
function sendBusinessInvitationStage(dependencies: WorkerDependencies, env: Env, operationId: string, stage: BusinessInvitationStage) {
  const invitations = dependencies.classifiedsBusinessInvitations;
  if (!invitations) return;
  const [event, released] = stage === "invitation"
    ? ["classifieds.business_invitations.send", businessInvitationsReleased] as const
    : ["classifieds.business_invitations.remind", businessInvitationRemindersReleased] as const;
  return runTask(env, event, operationId, async () => {
    if (!(await released(env.FLAGS))) return undefined;
    const result = await invitations(env).sendDue(businessInvitationsPerRun, stage);
    return result.sent || result.retrying || result.failed || result.skipped ? { ...result } : undefined;
  });
}

/** Reminds administrators once a day of requests nobody decided; the domain picks the hour and the requests. */
function remindBusinessClaims(dependencies: WorkerDependencies, env: Env, operationId: string, now: number) {
  const reminders = dependencies.classifiedsBusinessClaimReminders;
  if (!reminders) return;
  return runTask(env, "classifieds.business_claims.remind", operationId, async () => {
    const result = await reminders(env).sendDue(now);
    if (result.failed > 0) console.warn(JSON.stringify({ severity: "WARNING", ...maintenanceEvent(env, "business_claim_notice_failed", operationId), outcome: "failed", count: result.failed }));
    return result.requests ? result : undefined;
  });
}

/** Sends administrators the day's news; the domain picks the hour and what counts as news. */
function sendAdministratorDigest(dependencies: WorkerDependencies, env: Env, operationId: string, now: number) {
  const digest = dependencies.classifiedsAdministratorDigest;
  if (!digest) return;
  return runTask(env, "classifieds.administrator_digest.send", operationId, async () => {
    const result = await digest(env).sendDue(now);
    if (result.failed > 0) console.warn(JSON.stringify({ severity: "WARNING", ...maintenanceEvent(env, "administrator_digest_failed", operationId), outcome: "failed", count: result.failed }));
    return result.news ? result : undefined;
  });
}

/** Deletes for good, with their ads and catalog, the identities whose 30-day trash window closed. */
function purgeTrash(dependencies: WorkerDependencies, env: Env, operationId: string, now: number) {
  const persistence = dependencies.classifiedsPersistence;
  if (!persistence) return;
  return runTask(env, "classifieds.identity_trash.purge", operationId, async () => {
    const purged = await purgeTrashedIdentities(persistence(env), now, operationId);
    return purged ? { purged } : undefined;
  });
}

/** One hourly trigger qualifies once and runs every task under one operation id; a failure in one never skips the others. */
export async function runClassifiedsMaintenance(dependencies: WorkerDependencies, env: Env, now: number) {
  const operationId = crypto.randomUUID();
  if (!(await isQualified(dependencies))) return;
  const failure = (await Promise.allSettled([sweepPhotos(dependencies, env, operationId), expireAudits(dependencies, env, operationId, now), exportSupplySnapshot(dependencies, env, operationId, now), sendBusinessInvitationStage(dependencies, env, operationId, "invitation"), sendBusinessInvitationStage(dependencies, env, operationId, "reminder"), remindBusinessClaims(dependencies, env, operationId, now), sendAdministratorDigest(dependencies, env, operationId, now), purgeTrash(dependencies, env, operationId, now)]))
    .find(result => result.status === "rejected");
  if (failure) throw failure.reason;
}
