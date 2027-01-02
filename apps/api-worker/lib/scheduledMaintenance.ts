import { removeReportedPhotos, runClassifiedsMaintenance } from "./classifiedsMaintenance";
import { runMediaMaintenance } from "./mediaMaintenance";
import { runBlogIndexReconciliation } from "./editorialIndexReconciliation";
import { expireSyntheticJourney } from "./syntheticJourney";
import type { WorkerDependencies } from "./workerDependencies";

const hourly = (dependencies: WorkerDependencies, env: Env, scheduledTime: number) => new Date(scheduledTime).getUTCMinutes() !== 0
  ? []
  : [Promise.resolve(dependencies.expireAuthentication?.(env, scheduledTime)), runClassifiedsMaintenance(dependencies, env, scheduledTime), runMediaMaintenance(dependencies, env, scheduledTime), runBlogIndexReconciliation(dependencies, env), expireSyntheticJourney(dependencies, env, scheduledTime)];

/** The trigger fires every five minutes; the work on the hour runs then. A failure in one never skips the others, and the first one fails the run. */
export async function runScheduledMaintenance(dependencies: WorkerDependencies, env: Env, scheduledTime: number) {
  const failure = (await Promise.allSettled([removeReportedPhotos(dependencies, env, crypto.randomUUID()), ...hourly(dependencies, env, scheduledTime)]))
    .find(result => result.status === "rejected");
  if (failure) throw failure.reason;
}
